// weave:workbench-conversation-dictation
import AVFoundation
import Foundation
import Speech

private let terms = ["JanusX", "Codex", "Claude", "OpenAI", "API", "TypeScript", "Electron", "GitHub", "npm run test", "会话", "工作区"]
private enum Failure: String, Error { case model, microphone, recognition, empty }

private func emit(_ state: String, _ text: String = "") {
    guard var data = try? JSONEncoder().encode(["state": state, "text": text]) else { return }
    data.append(10)
    FileHandle.standardOutput.write(data)
}

private func fail(_ error: Error) -> Never {
    emit("error", (error as? Failure ?? .recognition).rawValue)
    exit(1)
}

private func finish(_ transcript: String) -> Never {
    let text = transcript.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !text.isEmpty else { fail(Failure.empty) }
    emit("final", text)
    exit(0)
}

// The parent closes stdin on stop. Losing the parent also stops capture.
private func capture(_ send: @escaping (AVAudioPCMBuffer) -> Void) async throws {
    #if DICTATION_TEST
    let file = try AVAudioFile(forReading: URL(fileURLWithPath: CommandLine.arguments[2]))
    emit("recording")
    while file.framePosition < file.length {
        let chunk = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: 2048)!
        try file.read(into: chunk)
        send(chunk)
    }
    #else
    guard AVCaptureDevice.authorizationStatus(for: .audio) == .authorized else { throw Failure.microphone }
    let engine = AVAudioEngine()
    let input = engine.inputNode
    let format = input.outputFormat(forBus: 0)
    guard format.sampleRate > 0, format.channelCount > 0 else { throw Failure.microphone }
    input.installTap(onBus: 0, bufferSize: 2048, format: format) { buffer, _ in send(buffer) }
    defer { engine.stop(); input.removeTap(onBus: 0) }
    do { try engine.start() } catch { throw Failure.microphone }
    emit("recording")
    await withCheckedContinuation { continuation in
        DispatchQueue.global().async {
            _ = readLine()
            continuation.resume()
        }
    }
    #endif
}

#if compiler(>=6.2)
@available(macOS 26, *)
private func transcribe<T: SpeechModule>(_ module: T, text: @escaping (T.Result) -> String) async throws -> Never {
    let analyzer = SpeechAnalyzer(modules: [module])
    let context = AnalysisContext()
    context.contextualStrings[.general] = terms
    try await analyzer.setContext(context)
    guard let format = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [module]) else { throw Failure.model }
    let (stream, sink) = AsyncStream<AnalyzerInput>.makeStream()
    try await analyzer.start(inputSequence: stream)
    let transcript = Task {
        var committed = ""
        for try await result in module.results {
            let phrase = text(result)
            emit("preview", committed + phrase)
            if result.isFinal { committed += phrase }
        }
        return committed
    }

    // A tap delivers hardware-rate PCM. Convert each input exactly once, keeping
    // resampler state between callbacks and handing owned buffers to the analyzer.
    var converter: AVAudioConverter?
    try await capture { buffer in
        if converter == nil { converter = AVAudioConverter(from: buffer.format, to: format) }
        let capacity = AVAudioFrameCount(ceil(Double(buffer.frameLength) * format.sampleRate / buffer.format.sampleRate)) + 32
        guard let converter, let output = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: capacity) else { fail(Failure.microphone) }
        var consumed = false
        let status = converter.convert(to: output, error: nil) { _, flag in
            if consumed { flag.pointee = .noDataNow; return nil }
            consumed = true
            flag.pointee = .haveData
            return buffer
        }
        if status == .error { fail(Failure.microphone) }
        if output.frameLength > 0 { sink.yield(AnalyzerInput(buffer: output)) }
    }
    sink.finish()
    try await analyzer.finalizeAndFinishThroughEndOfInput()
    finish(try await transcript.value)
}
#endif

private func legacy(_ locale: Locale) async throws {
    guard let recognizer = SFSpeechRecognizer(locale: locale), recognizer.supportsOnDeviceRecognition,
          recognizer.isAvailable else { throw Failure.model }
    let request = SFSpeechAudioBufferRecognitionRequest()
    request.requiresOnDeviceRecognition = true
    request.shouldReportPartialResults = true
    request.addsPunctuation = true
    request.contextualStrings = terms
    let task = recognizer.recognitionTask(with: request) { result, error in
        if let result {
            let text = result.bestTranscription.formattedString
            if result.isFinal { finish(text) }
            emit("preview", text)
        }
        if let error { fail(error) }
    }
    try await capture { request.append($0) }
    request.endAudio()
    defer { task.cancel() }
    try await Task.sleep(nanoseconds: 12_000_000_000)
    throw Failure.recognition
}

@main
private struct Dictation {
    static func main() async {
        let locale = Locale(identifier: CommandLine.arguments[1])
        do {
            #if compiler(>=6.2)
            if #available(macOS 26, *) {
                if let match = await DictationTranscriber.supportedLocale(equivalentTo: locale),
                   await DictationTranscriber.installedLocales.contains(match) {
                    try await transcribe(DictationTranscriber(locale: match, preset: .progressiveLongDictation)) { String($0.text.characters) }
                }
                if SpeechTranscriber.isAvailable, let match = await SpeechTranscriber.supportedLocale(equivalentTo: locale),
                   await SpeechTranscriber.installedLocales.contains(match) {
                    try await transcribe(SpeechTranscriber(locale: match, preset: .progressiveTranscription)) { String($0.text.characters) }
                }
            }
            #endif
            try await legacy(locale)
        } catch { fail(error) }
    }
}
