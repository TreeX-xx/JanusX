// weave:workbench-browser-control
export const WINDOW_PREVIEW = {
  open: 'window-preview:open', owners: 'window-preview:owners', layout: 'window-preview:layout',
  action: 'window-preview:action', changed: 'window-preview:changed',
  list: 'window-preview:list', frame: 'window-preview:frame', stop: 'window-preview:stop',
} as const

export interface PreviewSource {
  id: number
  pid: number
  app: string
  title: string
  display: number | null
}
export type PreviewError = 'permission' | 'unavailable' | 'gone' | 'busy'
export type PreviewAnchor = { owner: string; x: number; y: number; width: number; height: number }
export type PreviewState = { source?: PreviewSource; waiting?: 'target' | PreviewError; paused: boolean; near: boolean }
export type PreviewAction = 'ready' | 'toggle' | 'switch' | 'close' | { select: PreviewSource }
export interface WindowPreviewAPI {
  open(owner: string): void
  onOwners(listener: (owners: string[]) => void): () => void
  layout(anchors: PreviewAnchor[]): void
  act(action: PreviewAction): void
  onChange(listener: (state: PreviewState) => void): () => void
  list(requestPermission?: boolean): Promise<PreviewSource[] | PreviewError>
  frame(session: string, id: number, pid: number): Promise<{ jpeg: string } | PreviewError>
  stop(session: string): void
}
