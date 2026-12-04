import type { EditorDelivery, EditorOpenRequest, EditorOpenResult } from '../editor'
import type { OperationResult } from './workspace'
import type { UsageLedgerPage, UsageLedgerQuery } from '../usage'
import type { HistoryEngine, HistorySourceSettings, HistorySourcesView } from '../history-sources'

export const SYSTEM_CHANNELS = {
  defaultShell: 'system:getDefaultShell', platform: 'system:getPlatform',
  openDirectory: 'dialog:openDirectory', saveFile: 'dialog:saveFile', showMessageBox: 'dialog:showMessageBox',
  getFocused: 'window:get-focused', focusChanged: 'window:focus-changed',
  getMaximized: 'window:get-maximized', maximizedChanged: 'window:maximized-changed',
  getFullScreen: 'window:get-full-screen', fullScreenChanged: 'window:full-screen-changed',
  setFullScreen: 'window:set-full-screen',
  minimize: 'window:minimize', maximize: 'window:maximize', close: 'window:close',
  dragMainResize: 'window:drag-main-resize',
  openEditor: 'editor-window:open', refreshEditor: 'editor-window:refresh', editorReady: 'editor-window:ready', editorReceived: 'editor-window:received', editorHostReady: 'editor-window:host-ready', embedEditor: 'editor-window:embed', editorEmbedded: 'editor-window:embedded',
  setAlwaysOnTop: 'editor-window:set-always-on-top', runtimeTelemetry: 'runtime-telemetry:get', usageLedger: 'usage-ledger:list',
  editorViewed: 'editor-window:viewed',
  minimizedEditors: 'editor-window:minimized', restoreEditor: 'editor-window:restore',
  requestEditorClose: 'editor-window:request-close', confirmEditorClose: 'editor-window:confirm-close',
  toastReady: 'desktop-toast:ready', toastPainted: 'desktop-toast:painted', toastAction: 'desktop-toast:action', toastShow: 'desktop-toast:show', toastHide: 'desktop-toast:hide',
  getLanguage: 'app:getLanguage', setLanguage: 'app:setLanguage', languageChanged: 'app:languageChanged', systemLocale: 'app:systemLocale',
  openVSCode: 'system:openVSCode',
  prepareQuit: 'app:prepareQuit',
  prepareQuitAck: 'app:prepareQuitAck',
} as const

export interface RuntimeTelemetryRequest {
  /** JanusX terminal identity. Main process resolves its exact external-session binding. */
  terminalId?: string
  preset?: 'shell' | 'claude' | 'codex' | 'opencode' | 'janus' | 'pi' | 'dsh' | 'agy'
  cwd?: string
  startedAt?: number
  sessionId?: string
}
export type RuntimeTelemetrySource = 'provider-event' | 'history' | 'terminal-text' | 'model-registry' | 'configuration'
export type RuntimeTelemetryConfidence = 'authoritative' | 'derived' | 'declared' | 'estimated'
export interface RuntimeTelemetrySnapshot {
  detectedModel?: string; contextTokens?: number; contextWindowTokens?: number; inputTokens?: number; outputTokens?: number
  cacheReadTokens?: number; cacheWriteTokens?: number; totalTokens?: number
  filePath?: string; sessionId?: string; observedAt?: number
  source?: RuntimeTelemetrySource; confidence?: RuntimeTelemetryConfidence
  /** How this external session was tied to one JanusX terminal: an adapter or
   *  hook event (exact), or main-process activity correlation (correlated). */
  sessionBinding?: 'exact' | 'correlated'
  /** Only present when the adapter has counted compactions for an exactly bound session. */
  compactionCount?: number
  compactionCountConfidence?: 'exact'
  /** The latest runtime model selection event for this session. */
  modelChangedAt?: number
}
export interface DesktopToastPayload {
  deliveryId?: number
  id?: string; type?: 'completed' | 'failed' | 'attention'; engine?: string; title?: string; body?: string
  terminalId?: string; workspaceId?: string; createdAt?: string
}

export interface DialogAPI {
  openDirectory(): Promise<{ canceled: boolean; filePaths: string[] }>
  saveFile(options: { defaultName?: string; extension?: string }): Promise<{ canceled: boolean; filePath?: string }>
  showMessageBox(options: { message: string; detail?: string; buttons: string[]; defaultId?: number; cancelId?: number }): Promise<{ response: number }>
}
export const WINDOW_RESIZE_EDGES = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const
export type WindowResizeEdge = typeof WINDOW_RESIZE_EDGES[number]
export type WindowResizeGesture =
  | { phase: 'start'; edge: WindowResizeEdge }
  | { phase: 'move'; dx: number; dy: number }
  | { phase: 'end' }

export interface MinimizedEditor { id: number; title: string; workspacePath: string }

export interface WindowAPI {
  getFocused(): Promise<boolean>
  onFocusChanged(callback: (focused: boolean) => void): () => void
  getMaximized(): Promise<boolean>
  onMaximizedChanged(callback: (maximized: boolean) => void): () => void
  getFullScreen(): Promise<boolean>
  onFullScreenChanged(callback: (fullScreen: boolean) => void): () => void
  setFullScreen(fullScreen: boolean): Promise<void>
  minimize(): Promise<void>; maximize(): Promise<void>; close(): Promise<void>
  dragMainResize?(gesture: WindowResizeGesture): void
  openEditor(payload: EditorOpenRequest): Promise<EditorOpenResult>
  onMinimizedEditors(callback: (editors: MinimizedEditor[]) => void): () => void
  restoreEditor(id: number): void
  editorReady(): void
  editorHostReady(): void
  onEditorCloseRequested(callback: () => void): () => void
  confirmEditorClose(): Promise<void>
  reportEditorViewed(payload: { filePath: string; workspacePath: string }): void
  onEditorViewed(callback: (payload: { filePath: string; workspacePath: string }) => void): () => void
  embedEditor(payload: EditorOpenRequest): Promise<EditorOpenResult>
  setAlwaysOnTop(value: boolean): Promise<{ value: boolean }>
  onEditorEmbedded(callback: (payload: EditorDelivery) => void): () => void
  onEditorRefresh(callback: (payload: EditorDelivery) => void): () => void
  editorReceived(requestId: string, success: boolean): void
}
export interface SystemAPI {
  getDefaultShell(): Promise<string>; getPlatform(): Promise<NodeJS.Platform>
  openVSCode(workspacePath: string): Promise<OperationResult>
  getRuntimeTelemetry(request: RuntimeTelemetryRequest): Promise<RuntimeTelemetrySnapshot | null>
  listUsageLedger(query: UsageLedgerQuery): Promise<UsageLedgerPage>
  getHistorySources(): Promise<HistorySourcesView>
  saveHistorySources(settings: HistorySourceSettings): Promise<HistorySourcesView>
  pickHistorySource(engine: HistoryEngine): Promise<string | null>
  getLanguage(): Promise<string | null>
  setLanguage(lang: string): Promise<void>
  getSystemLocale(): Promise<string>
  /** A null notification asks following windows to refresh the system locale. */
  onLanguageChanged(callback: (preference: string | null) => void): () => void
  onPrepareQuit(callback: () => Promise<void> | void): () => void
}
export interface DesktopToastAPI {
  painted(deliveryId: number): void
  ready(): void; action(action: 'activate' | 'dismiss'): void
  onShow(callback: (payload: DesktopToastPayload) => void): () => void
  onHide(callback: () => void): () => void
}
