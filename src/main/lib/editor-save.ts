// weave:plugins-sdk — host-reviewed drafts and version checks.
import { createHash } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import type { FileSaveResult } from '../../shared/ipc/workspace'
import { editorTextByteLimit } from '../../shared/editor'
import { readEditorBaseline } from '../plugins/files'
import { localPlatform } from '../platform/local-platform'
import { SerialQueue } from './atomic-file'

export function editorTextVersion(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex')
}

// Serialize all editor saves, including legacy saves, so two host requests cannot
// both commit against one baseline. External processes do not share this queue.
const saves = new SerialQueue()
export function saveEditorText(path: string, content: string, expectedVersion: string | undefined,
  write: () => Promise<void>): Promise<FileSaveResult> {
  return saves.run(async () => {
    const maxBytes = editorTextByteLimit(path)
    if (Buffer.byteLength(content, 'utf8') > maxBytes) throw new Error(`File exceeds ${maxBytes} bytes`)
    if (expectedVersion !== undefined && !/^[a-f0-9]{64}$/.test(expectedVersion)) throw new Error('Invalid document version')
    for (let attempt = 0; ; attempt++) {
      if (expectedVersion !== undefined) {
        try {
          const current = await readEditorBaseline(path, maxBytes)
          const version = editorTextVersion(current)
          if (version !== expectedVersion) {
            // Match file.read including the BOM. The renderer keeps it outside the editable document.
            const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(current)
            return { conflict: true, error: 'DOCUMENT_CONFLICT', current: { text, version } }
          }
        } catch { return { conflict: true, error: 'DOCUMENT_CONFLICT' } }
      }
      try {
        await write()
        return { success: true, ...(expectedVersion === undefined ? {} : { version: editorTextVersion(content) }) }
      } catch (error) {
        // A scanner can briefly hold the Windows rename target. Verify the
        // baseline again on every retry, and never retry unversioned exports.
        const code = (error as NodeJS.ErrnoException).code
        if (localPlatform() !== 'win32' || !expectedVersion || attempt >= 3 || (code !== 'EPERM' && code !== 'EBUSY')) throw error
        await delay(25 * 2 ** attempt)
      }
    }
  })
}
