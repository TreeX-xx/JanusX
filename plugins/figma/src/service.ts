import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { JsonValue } from '@janusx/plugin-sdk'
import { SerialQueue, writeFileAtomic, type NativePeer, type NativePluginImplementation } from '@janusx/plugin-sdk/native'
import { designReference } from './design'
import { readDesign } from './read'

export async function createService(context: JsonValue, host: NativePeer): Promise<NativePluginImplementation> {
  const path = join((context as { directory: string }).directory, 'figma-token.enc')
  const updates = new SerialQueue()
  const stopped = new AbortController()
  async function ciphertext() {
    try { return await readFile(path, 'utf8') } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw cause
    }
  }
  return {
    async call(method, value, signal): Promise<JsonValue> {
      const { input, project } = value as { input: Record<string, JsonValue>; project: { id: string } | null }
      try {
        if (method === 'token.status') return { configured: Boolean(await ciphertext()) }
        if (method === 'token.save' || method === 'token.remove') {
          if (project) throw new Error('settings-only')
          await updates.run(async () => {
            if (method === 'token.remove') { await rm(path, { force: true }); return }
            const token = input.token
            if (typeof token !== 'string' || !/^[!-~]{1,4096}$/.test(token)) throw new Error('invalid-token')
            const encrypted = await host.call('desktop.encrypt', { text: token }, signal)
            if (typeof encrypted !== 'string' || !encrypted) throw new Error('encryption')
            await writeFileAtomic(path, encrypted)
          })
          return { configured: method === 'token.save' }
        }
        if (!project || typeof input.url !== 'string') throw new Error('invalid-link')
        const ref = designReference(input.url)
        if (method === 'design.open') {
          await host.call('desktop.external', { url: ref.url }, signal)
          return { opened: true }
        }
        if (method !== 'design.read') throw new Error('invalid-request')
        const encrypted = await ciphertext()
        if (!encrypted) throw new Error('missing-token')
        const token = await host.call('desktop.decrypt', { value: encrypted }, signal)
        if (typeof token !== 'string' || !token) throw new Error('encryption')
        const bounded = AbortSignal.any([signal, stopped.signal, AbortSignal.timeout(22_000)])
        const design = await readDesign(ref.url, token, bounded)
        return { ...design }
      } catch (cause) {
        const error = cause instanceof Error ? cause.message : ''
        const known = ['invalid-link', 'missing-token', 'access-denied', 'not-found', 'rate-limit', 'figma-error', 'too-large', 'invalid-token', 'settings-only']
        return { error: known.includes(error) ? error : method.startsWith('token.') ? 'token-error' : 'request-failed' }
      }
    },
    async stop() { stopped.abort() },
  }
}
