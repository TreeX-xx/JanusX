// weave:plugins-integrations-remote
export type Target = { host: string; port: number; username: string; label: string }
export type Phase = 'idle' | 'connecting' | 'verify' | 'ready' | 'offline'
export type SystemSample = {
  hostname: string
  system: string
  cpu: number | null
  totalMB: number | null
  freeMB: number | null
  distros: string[]
  at: number
}
export type Engine = { available: boolean; version?: string; endpoint?: string; error?: string }
export type Container = {
  id: string
  name: string
  image: string
  state: string
  status: string
  ports: string
}
export type Log = { id: string; name: string; text: string; at: number; lines: number; limited: boolean }
export type Config = { path: string; version: string; text: string; reloadId: string | null }
export const pageSize = 50
export const transferLimit = 64 * 1024 * 1024
export type FileEntry = { name: string; folder: boolean; size: number; modified: number }
export type Directory = {
  root: string; id: string; shared: boolean; path: string; entries: FileEntry[]
  offset: number; total: number; filter: string; skipped: number; recursive: boolean; limited: boolean
}
export type DocumentPreview = {
  path: string; version: string; size: number; kind: 'text' | 'office' | 'image'
  text: string; image?: { mimeType: string; data: string }; editable: boolean; limited: boolean
}
export const fileActions = ['newFolder', 'newFile', 'editFile', 'copyFile', 'moveFile', 'trashFile', 'restoreFile', 'upload', 'download'] as const
export type FileAction = typeof fileActions[number]
export type FilePlan = {
  root: string; action: FileAction; path: string; destination?: string; size?: number; version?: string
  local?: string
}
export type ContainerAction = 'start' | 'stop' | 'restart'
export type Action = 'connect' | 'disconnect' | 'overview' | 'select' | 'list' | 'logs' | 'open' | 'read' | 'edit' | ContainerAction
  | 'folder' | 'directory' | 'document' | 'shareFolder' | FileAction
export type Operation = {
  id: string
  actor: 'user' | 'codex' | 'system'
  action: Action
  target: string
  environment: string
  subject: string
  at: number
  state: 'running' | 'pending' | 'approved' | 'completed' | 'rejected' | 'failed' | 'unknown' | 'expired'
  steps: string[]
  code?: string
  backup?: string
  recovery?: { path: string; backup: string; version: string; root: string }
  health?: string
}
export type Pending = {
  id: string
  expires: number
  container?: Container
  action: 'edit' | ContainerAction | FileAction
  item?: FilePlan
  edit?: { path: string; from: string; to: string; version: string }
}
export type Snapshot = {
  session: string
  revision: number
  managed: boolean
  bound: boolean
  phase: Phase
  target: Target | null
  fingerprint: string
  error: string
  environment: string
  sample: SystemSample | null
  samples: { cpu: number | null; memory: number | null }[]
  engine: Engine | null
  sftp: boolean | null
  containers: Container[] | null
  log: Log | null
  config: Config | null
  directory: Directory | null
  document: DocumentPreview | null
  pending: Pending | null
  history: Operation[]
  busy: boolean
  updated: number
}
export type PanelResponse = { ok: boolean; snapshot?: Snapshot; error?: string }
export const maxFileBytes = 32 * 1024
export const maxLogLines = 200
