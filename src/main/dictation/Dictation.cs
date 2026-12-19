// weave:workbench-conversation-windows-dictation
// Windows x64, .NET Framework. No audio or transcript is written to disk.
using System;
using System.Collections.Concurrent;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using NAudio;
using NAudio.Wave;
using SherpaOnnx;

internal sealed class Dictation
{
    const int Rate = 16000;
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
    static volatile bool stop;
    readonly OnlineRecognizer recognizer;
    readonly OnlineStream stream;
    string confirmed = "";
    string preview = "";

    Dictation(OnlineRecognizer recognizer, OnlineStream stream)
    {
        this.recognizer = recognizer;
        this.stream = stream;
    }

    static void Send(string state, string text)
    {
        Console.WriteLine(Json.Serialize(new { state, text }));
        Console.Out.Flush();
    }

    static void Main(string[] args)
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        Directory.SetCurrentDirectory(AppDomain.CurrentDomain.BaseDirectory);
        bool replay = args.Length == 2 && args[0] == "--wav";
        if (!replay)
        {
            // Stop on EOF, including when Electron exits during model loading.
            new Thread(() => {
                try { Console.In.Read(); }
                finally { stop = true; }
            }) { IsBackground = true }.Start();
        }
        try
        {
            var cfg = new OnlineRecognizerConfig();
            cfg.ModelConfig.Tokens = "tokens.txt";
            cfg.ModelConfig.Transducer.Encoder = "encoder.int8.onnx";
            cfg.ModelConfig.Transducer.Decoder = "decoder.onnx";
            cfg.ModelConfig.Transducer.Joiner = "joiner.int8.onnx";
            cfg.ModelConfig.ModelType = "zipformer2";
            cfg.ModelConfig.NumThreads = 1;
            cfg.ModelConfig.Provider = "cpu";
            cfg.FeatConfig.SampleRate = Rate;
            cfg.FeatConfig.FeatureDim = 80;
            cfg.EnableEndpoint = 1;
            cfg.Rule1MinTrailingSilence = 2.4f;
            cfg.Rule2MinTrailingSilence = 1.25f;
            cfg.Rule3MinUtteranceLength = 45;
            cfg.DecodingMethod = "greedy_search";
            using (var recognizer = new OnlineRecognizer(cfg))
            using (var stream = recognizer.CreateStream())
            {
                var session = new Dictation(recognizer, stream);
                if (replay) session.Replay(args[1]);
                else if (stop || !session.Record()) return;
                // Drain the last chunk before publishing exactly one final result.
                stream.AcceptWaveform(Rate, new float[Rate]);
                stream.InputFinished();
                Send("final", session.Decode(true));
            }
        }
        catch (MmException) { Send("error", "windowsMicrophone"); }
        catch (UnauthorizedAccessException) { Send("error", "windowsMicrophone"); }
        catch (Exception) { Send("error", "recognition"); }
    }

    // File input is only used by the local regression harness. IPC accepts locales only.
    void Replay(string path)
    {
        using (var file = new WaveFileReader(path))
        {
            var format = file.WaveFormat;
            if (format.SampleRate != Rate || format.Channels != 1 || format.BitsPerSample != 16)
                throw new InvalidDataException();
            Send("recording", "");
            var block = new byte[1280];
            int count;
            while ((count = file.Read(block, 0, block.Length)) > 0) Push(Samples(block, count));
        }
    }

    bool Record()
    {
        if (WaveIn.DeviceCount == 0) { Send("error", "noDevice"); return false; }
        using (var frames = new BlockingCollection<float[]>())
        using (var mic = new WaveInEvent {
            DeviceNumber = -1, WaveFormat = new WaveFormat(Rate, 16, 1),
            BufferMilliseconds = 40, NumberOfBuffers = 6
        })
        {
            Exception failure = null;
            mic.DataAvailable += (s, e) => frames.Add(Samples(e.Buffer, e.BytesRecorded));
            mic.RecordingStopped += (s, e) => { if (e.Exception != null) failure = e.Exception; frames.CompleteAdding(); };
            mic.StartRecording();
            var clock = Stopwatch.StartNew();
            Send("recording", "");
            long lastAudio = 0, stoppedAt = -1;
            while (!frames.IsCompleted)
            {
                long now = clock.ElapsedMilliseconds;
                if (stoppedAt < 0 && (stop || now >= 180000 || now - lastAudio > 3000))
                {
                    if (now - lastAudio > 3000) failure = new IOException();
                    stoppedAt = now;
                    mic.StopRecording();
                }
                float[] data;
                if (frames.TryTake(out data, 50))
                {
                    lastAudio = now;
                    Push(data);
                }
                else if (stoppedAt >= 0 && now - stoppedAt > 3000) break;
            }
            if (failure != null || stoppedAt < 0 || !frames.IsCompleted)
            {
                Send("error", "windowsMicrophone");
                return false;
            }
        }
        return true;
    }

    static float[] Samples(byte[] bytes, int count)
    {
        var pcm = new float[count / 2];
        for (int i = 0; i < pcm.Length; ++i) pcm[i] = BitConverter.ToInt16(bytes, i * 2) / 32768f;
        return pcm;
    }

    void Push(float[] pcm)
    {
        stream.AcceptWaveform(Rate, pcm);
        if (!recognizer.IsReady(stream)) return;
        string text = Decode(false);
        if (text == preview) return;
        preview = text;
        Send("preview", text);
    }

    string Decode(bool final)
    {
        while (recognizer.IsReady(stream)) recognizer.Decode(stream);
        string part = recognizer.GetResult(stream).Text.Trim();
        part = Regex.Replace(part, @"(?<=[，。！？、；：]) +(?=[\u4e00-\u9fff])", "");
        string text = part.Length == 0 ? confirmed : confirmed.Length == 0 ? part : confirmed + " " + part;
        if (!final && recognizer.IsEndpoint(stream))
        {
            confirmed = text;
            recognizer.Reset(stream);
        }
        return text;
    }
}
