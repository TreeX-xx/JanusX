import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { readFile, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import type { JsonValue } from '@janusx/plugin-sdk'
import { SerialQueue, writeFileAtomic, type NativePeer, type NativePluginImplementation } from '@janusx/plugin-sdk/native'
import { accessToken, createDocument, FeishuRejection, folderTarget, normalizeDraft, writeDocument, type Account, type Publication } from './publication'

const exec = promisify(execFile)
async function optionalFile(path: string) {
  try { return await readFile(path, 'utf8') } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw cause
  }
}

export async function createService(context: JsonValue, host: NativePeer): Promise<NativePluginImplementation> {
  const { directory } = context as { directory: string }
  const accountPath = join(directory, 'app.enc')
  const writes = new SerialQueue()
  const stopped = new AbortController()
  async function account(signal: AbortSignal): Promise<Account | null> {
    const encrypted = await optionalFile(accountPath)
    if (!encrypted) return null
    const clear = await host.call('desktop.decrypt', { value: encrypted }, signal)
    if (typeof clear !== 'string') throw new Error('keychain')
    return JSON.parse(clear)
  }

  return {
    async call(method, value, requestSignal): Promise<JsonValue> {
      const { input, project } = value as { input: Record<string, JsonValue>; project: { id: string; root: string; name: string } | null }
      const signal = AbortSignal.any([requestSignal, stopped.signal, AbortSignal.timeout(24_000)])
      try {
        if (method === 'account.status') return { appId: (await account(signal))?.appId ?? '' }
        if (method === 'account.save' || method === 'account.remove') {
          if (project) throw new Error('settings-only')
          return await writes.run(async () => {
            signal.throwIfAborted()
            if (method === 'account.remove') { await rm(accountPath, { force: true }); return { appId: '' } }
            const appId = String(input.appId ?? '').trim(), appSecret = String(input.appSecret ?? '').trim()
            if (!/^cli_[A-Za-z0-9]+$/.test(appId) || !appSecret || appSecret.length > 512) throw new Error('invalid-account')
            await accessToken({ appId, appSecret }, signal)
            const encrypted = await host.call('desktop.encrypt', { text: JSON.stringify({ appId, appSecret }) }, signal)
            if (typeof encrypted !== 'string' || !encrypted) throw new Error('keychain')
            await writeFileAtomic(accountPath, encrypted)
            return { appId }
          })
        }
        if (!project?.root) throw new Error('project-required')
        if (method === 'summary.read') {
          try {
            const { stdout } = await exec('git', ['--no-pager', '-c', 'log.showSignature=false', 'log',
              '--since=7 days ago', '--max-count=25', '--no-decorate', '--format=%s', 'HEAD', '--', '.'],
              { cwd: project.root, env: { ...process.env, GIT_CEILING_DIRECTORIES: dirname(project.root) },
                signal, maxBuffer: 128 * 1024, windowsHide: true })
            return { name: project.name, subjects: stdout.trim().split('\n').filter(Boolean).map(line => line.slice(0, 600)) }
          } catch (cause) {
            signal.throwIfAborted()
            if ((cause as NodeJS.ErrnoException).code === 'ENOENT' || typeof (cause as { code?: unknown }).code === 'number') return { name: project.name, subjects: [] }
            throw cause
          }
        }
        const scope = createHash('sha256').update(project.id + '\0' + project.root).digest('hex')
        const file = join(directory, 'publications', scope + '.json')
        const load = async (): Promise<Publication | null> => JSON.parse(await optionalFile(file) ?? 'null')
        const store = async (pub: Publication) => { await writeFileAtomic(file, JSON.stringify(pub)); return pub }
        if (method === 'publication.read') return await load()
        if (method === 'publication.open') {
          const pub = await load()
          if (!pub || pub.id !== input.id) throw new Error('stale-preview')
          const url = pub.documentId ? folderTarget(pub.folder).origin + '/docx/' + pub.documentId : pub.folder
          await host.call('desktop.external', { url }, signal)
          return { opened: true }
        }
        return await writes.run(async () => {
          signal.throwIfAborted()
          let pub = await load()
          if (method === 'publication.prepare') {
            if ((pub?.id ?? null) !== input.previous || (pub?.phase ?? null) !== input.phase) throw new Error('stale-preview')
            return store({ ...normalizeDraft(input), id: randomUUID(), phase: 'ready' })
          }
          if (method !== 'publication.publish' || !pub || pub.id !== input.id) throw new Error('stale-preview')
          if (pub.phase === 'published') return pub
          if (pub.phase === 'creating') throw new Error('check-folder')
          const credentials = await account(signal)
          if (!credentials || (pub.appId && pub.appId !== credentials.appId)) throw new Error('account-required')
          const token = await accessToken(credentials, signal)
          if (!pub.documentId) {
            // Document creation has no idempotency key. Persist intent before the request.
            pub = await store({ ...pub, phase: 'creating', appId: credentials.appId })
            let document: Awaited<ReturnType<typeof createDocument>>
            try { document = await createDocument(pub, token, signal) } catch (cause) {
              if (cause instanceof FeishuRejection) await store({ ...pub, phase: 'ready' })
              throw cause
            }
            pub = await store({ ...pub, phase: 'writing', ...document })
          }
          await writeDocument(pub, token, signal)
          return store({ ...pub, phase: 'published' })
        })
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : ''
        const known = ['settings-only', 'invalid-account', 'keychain', 'project-required', 'invalid-folder',
          'invalid-summary', 'stale-preview', 'account-required', 'check-folder']
        return { error: known.includes(message) || cause instanceof FeishuRejection ? message : 'request-failed' }
      }
    },
    async stop() { stopped.abort(); await writes.run(async () => {}) },
  }
}
