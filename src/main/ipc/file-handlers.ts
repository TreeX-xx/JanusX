import { app, ipcMain, shell, type IpcMainInvokeEvent } from 'electron'
import { isAbsolute, join, normalize } from 'node:path'
import { constants } from 'node:fs'
import { open, stat } from 'node:fs/promises'
import { parseRuntimeResource } from '../../shared/workspace-runtime'
import { ConversationAttachmentImporter } from '../lib/conversation-attachment'
import { workspaceFileIpc } from '../workspace/runtime-ipc'
import { extname } from 'node:path'
import { FILE_CHANNELS, MAX_LOCAL_STL_BYTES } from '../../shared/ipc/workspace'
import { authorizeRendererAction, type RendererActionAuthorizer } from '../agent/runtime/shell-runtime'
import { janusWorkspaceFs } from '@janus-agent/agent-core'
import { htmlPreviewServer } from '../preview/html-preview-server'
import { editorTextVersion, saveEditorText } from '../lib/editor-save'
import type { ConversationAttachmentImport, FilePreviewLease, HtmlPreviewRequest, StlReadResult } from '../../shared/ipc/workspace'
import { editorTextByteLimit } from '../../shared/editor'
import { externalLinkUrl } from '../../shared/external-link'

const MIME_MAP: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.bmp': 'image/bmp',
}

export function registerFileHandlers(authorize: RendererActionAuthorizer = authorizeRendererAction): void {
  // Preview tabs can point outside the workspace; use their actual file identity.
  ipcMain.handle(FILE_CHANNELS.reveal, async (event, filePath: string) => {
    try {
      if (event.senderFrame !== event.sender.mainFrame) throw new Error('File reveal requires the application frame')
      if (typeof filePath !== 'string' || filePath.includes('\0') || parseRuntimeResource(filePath) || !isAbsolute(filePath)) {
        throw new Error('A local absolute file path is required')
      }
      const target = normalize(filePath)
      await stat(target)
      shell.showItemInFolder(target)
      return { success: true }
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) }
    }
  })
  const attachments = new ConversationAttachmentImporter(join(app.getPath('userData'), 'conversation-attachments'))
  const attachmentOwners = new Set<number>()
  ipcMain.handle(FILE_CHANNELS.importConversationAttachment, async (event, request: ConversationAttachmentImport) => {
    if (event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid attachment frame')
    const owner = event.sender.id
    if (!attachmentOwners.has(owner)) {
      attachmentOwners.add(owner)
      event.sender.once('destroyed', () => { attachmentOwners.delete(owner); void attachments.releaseOwner(owner) })
    }
    const result = await attachments.dispatch(owner, request)
    if (event.sender.isDestroyed()) {
      await attachments.releaseOwner(owner)
      throw new Error('Attachment window closed')
    }
    return result
  })
  ipcMain.handle(FILE_CHANNELS.openPreviewLink, async (event, value: string) => {
    if (event.senderFrame !== event.sender.mainFrame) throw new Error('Preview links require the application frame')
    const url = externalLinkUrl(value)
    if (!url) throw new Error('Invalid preview link')
    await shell.openExternal(url.href)
  })
  const previewOwners = new Set<number>()
  const openPreview = async (event: IpcMainInvokeEvent, create: (owner: number) => Promise<FilePreviewLease>) => {
    if (event.senderFrame !== event.sender.mainFrame) throw new Error('File previews require the application frame')
    const owner = event.sender.id
    if (!previewOwners.has(owner)) {
      previewOwners.add(owner)
      event.sender.once('destroyed', () => { htmlPreviewServer.releaseOwner(owner); previewOwners.delete(owner) })
    }
    const lease = await create(owner)
    if (event.sender.isDestroyed()) { htmlPreviewServer.release(owner, lease.id); throw new Error('Preview window closed') }
    return lease
  }
  ipcMain.handle(FILE_CHANNELS.openHtmlPreview, (event, request: HtmlPreviewRequest) =>
    openPreview(event, owner => htmlPreviewServer.open(owner, request)))
  ipcMain.handle(FILE_CHANNELS.openVideoPreview, (event, path: string) =>
    openPreview(event, owner => htmlPreviewServer.openVideo(owner, path)))
  ipcMain.handle(FILE_CHANNELS.convertVideoPreview, (event, id: string) => {
    if (event.senderFrame !== event.sender.mainFrame) throw new Error('File previews require the application frame')
    return htmlPreviewServer.convertVideo(event.sender.id, id)
  })
  ipcMain.handle(FILE_CHANNELS.closeVideoPreview, (event, id: string) => htmlPreviewServer.release(event.sender.id, id))
  ipcMain.handle(FILE_CHANNELS.updateHtmlPreview, (event, id: string, content: string) => {
    if (event.senderFrame !== event.sender.mainFrame) throw new Error('Invalid preview frame')
    htmlPreviewServer.update(event.sender.id, id, content)
  })
  ipcMain.handle(FILE_CHANNELS.closeHtmlPreview, (event, id: string) => htmlPreviewServer.release(event.sender.id, id))
  workspaceFileIpc.handle(FILE_CHANNELS.read, async (_event, filePath: string) => {
    const limit = editorTextByteLimit(filePath)
    const result = await janusWorkspaceFs.readText(filePath, limit)
    if (!result.ok) return { error: result.error.message || 'Failed to read file' }
    // readText verifies UTF-8 and preserves the BOM, so this hashes the exact
    // bytes we display without reopening a file that may already have changed.
    const { content, mtime } = result.value
    const size = Buffer.byteLength(content)
    if (size > limit) return { error: `File exceeds ${limit} bytes` }
    return { content, encoding: 'utf-8', size, mtime, version: editorTextVersion(content) }
  })

  workspaceFileIpc.handle(FILE_CHANNELS.save, async (event, filePath: string, content: string, expectedVersion?: string) => {
    try {
      if (!await authorize(event, { workspaceRoot: filePath, toolName: 'legacy.file.save', actionRisk: 'write', source: 'renderer-user', preview: { summary: 'Save file changes', paths: [filePath], detail: `${content.length} characters`, truncated: false } })) return { error: 'File save denied by workspace policy' }
      const saved = await saveEditorText(filePath, content, expectedVersion, async () => {
        const result = await janusWorkspaceFs.writeText(filePath, content)
        if (!result.ok) throw result.error
      })
      return saved.success ? { ...saved, size: Buffer.byteLength(content) } : saved
    } catch (err: any) {
      return { error: err.message || 'Failed to save file' }
    }
  })

  workspaceFileIpc.handle(FILE_CHANNELS.readBinary, async (_event, filePath: string) => {
    try {
      const result = await janusWorkspaceFs.readBinary(filePath)
      if (!result.ok) throw result.error
      const { buffer, size, mtime } = result.value
      const ext = extname(filePath).toLowerCase()
      const mimeType = MIME_MAP[ext] || 'application/octet-stream'
      return { base64: buffer.toString('base64'), mimeType, size, mtime }
    } catch (err: any) {
      return { error: err.message || 'Failed to read binary file' }
    }
  })

  workspaceFileIpc.handle(FILE_CHANNELS.readStl, async (event, filePath: string): Promise<StlReadResult> => {
    if (event.senderFrame !== event.sender.mainFrame || typeof filePath !== 'string'
      || !isAbsolute(filePath) || extname(filePath).toLowerCase() !== '.stl') return { error: 'read-failed' }
    try {
      // Read from one file handle and bound the allocation even if the file grows during the read.
      const file = await open(filePath, constants.O_RDONLY | constants.O_NONBLOCK)
      try {
        const info = await file.stat()
        if (!info.isFile()) return { error: 'read-failed' }
        if (info.size > MAX_LOCAL_STL_BYTES) return { error: 'too-large', maxBytes: MAX_LOCAL_STL_BYTES }
        const bytes = new Uint8Array(info.size)
        for (let offset = 0; offset < bytes.length;) {
          const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset)
          if (!bytesRead) return { error: 'read-failed' }
          offset += bytesRead
        }
        const current = await file.stat()
        return current.size === info.size && current.mtimeMs === info.mtimeMs
          ? { bytes: bytes.buffer }
          : { error: 'read-failed' }
      } finally {
        await file.close()
      }
    } catch {
      return { error: 'read-failed' }
    }
  })

  workspaceFileIpc.handle(FILE_CHANNELS.stat, async (_event, filePath: string) => {
    try {
      const result = await janusWorkspaceFs.stat(filePath)
      if (!result.ok) throw result.error
      return result.value
    } catch (err: any) {
      return { error: err.message || 'Failed to stat file' }
    }
  })

}
