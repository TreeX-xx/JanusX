// weave:workbench-files-windows — the editor and the preview server accept the same containers.
export const VIDEO_MIME = {
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
} as const

export type VideoExtension = keyof typeof VIDEO_MIME

export function isVideoExtension(extension: string): extension is VideoExtension {
  return Object.hasOwn(VIDEO_MIME, extension)
}
