// weave:workbench-files-windows — temporary, seekable fallback for codecs the desktop cannot play.
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { VideoExtension } from '../../shared/video'
import type { VideoConversionResult } from '../../shared/ipc/workspace'
import { resolveCommand } from '../platform/command-resolver'
import { runProcess } from '../platform/process-host'
import { localRuntimeContext } from '../platform/runtime-context'
import { openLocalVideo, type VideoSource } from './video'

const MAX_OUTPUT = 1024 * 1024 * 1024
const INPUT_FORMAT: Record<VideoExtension, string> = {
  '.avi': 'avi', '.mov': 'mov', '.mp4': 'mov', '.m4v': 'mov', '.mkv': 'matroska', '.webm': 'matroska',
}

type Conversion = { video: VideoSource; dispose(): Promise<void> } | Extract<VideoConversionResult, { error: string }>

export async function convertForPlayback(url: string, extension: VideoExtension, signal: AbortSignal): Promise<Conversion> {
  const context = localRuntimeContext()
  const platform = context.identity.platform!
  const { path } = resolveCommand(platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg', { platform, env: context.env })
  if (!path) return { error: 'ffmpegMissing' }

  // Only the host supplies this loopback URL. Reuse the leased handle (or remote
  // buffer) for seeks, never reopen a user path or let FFmpeg probe a playlist.
  const env = Object.fromEntries(Object.entries(context.env).filter(([key]) => !/(_proxy$|^ffreport$)/i.test(key)))
  const directory = await mkdtemp(join(tmpdir(), 'janusx-video-'))
  const output = join(directory, 'preview.mp4')
  const cleanup = () => rm(directory, { recursive: true, force: true, maxRetries: 3 })
  let retained = false
  try {
    const result = await runProcess(path, [
      '-nostdin', '-hide_banner', '-loglevel', 'error', '-n',
      '-protocol_whitelist', 'http,tcp', '-f', INPUT_FORMAT[extension], '-i', url,
      '-map', '0:V:0', '-map', '0:a:0?', '-map_metadata', '-1', '-map_chapters', '-1',
      '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2', '-c:v', 'libx264', '-preset', 'veryfast',
      '-threads', '2', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-ac', '2',
      '-fs', String(MAX_OUTPUT), output,
    ], { cwd: directory, env, signal, timeoutMs: 10 * 60_000, maxOutputBytes: 64 * 1024 })
    signal.throwIfAborted()
    if (result.status === 'timed-out') return { error: 'conversionLimit' }
    if (result.status !== 'exited' || result.exitCode !== 0) return { error: 'invalid' }
    // FFmpeg can exit successfully after -fs truncated a file.
    if ((await stat(output)).size >= MAX_OUTPUT) return { error: 'conversionLimit' }
    const video = await openLocalVideo(output)
    retained = true
    return { video, dispose: () => video.data.close().finally(cleanup) }
  } finally {
    if (!retained) await cleanup()
  }
}
