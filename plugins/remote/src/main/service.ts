import type { JsonValue } from '@janusx/plugin-sdk'
import type { NativePluginImplementation } from '@janusx/plugin-sdk/native'
import { z } from 'zod'
import { Session } from './session'
import type { Dial } from './ssh'

const authority = z.object({
  session: z.string().uuid(), managed: z.boolean(),
  scope: z.object({ projectId: z.string().min(1), root: z.string().min(1) }).strict(),
  input: z.unknown(), choice: z.string().optional(),
}).strict()

// Only remote.panel is declared for views. The verified host supplies scope + session outside page input.
export function createService(dial: Dial, emit: (name: string, value: JsonValue) => void): NativePluginImplementation {
  const sessions = new Map<string, { scope: string; managed: boolean; client: Session }>()
  function release(id: string) {
    const record = sessions.get(id)
    sessions.delete(id)
    record?.client.close('', false)
  }
  return {
    async call(method, value, signal) {
      if (method === 'remote.release' && typeof value === 'string') { release(value); return null }
      if (method === 'remote.focus') { emit('remote.focus', { scope: null, data: null }); return null }
      const parsed = authority.safeParse(value)
      if (!parsed.success || !['remote.panel', 'remote.tool'].includes(method)) return { ok: false, error: 'NOT_ALLOWED' }
      const { session, managed, scope, input } = parsed.data
      const key = JSON.stringify([scope.projectId, scope.root])
      let record = sessions.get(session)
      if (!record && method === 'remote.panel') {
        const client = new Session(session, managed, dial, state => {
          if (sessions.get(session)?.client !== client) return
          emit('remote.changed', { scope, data: {
            session, connected: state.phase === 'ready', bound: state.bound, pending: Boolean(state.pending),
            label: state.target?.label || state.target?.host || '', environment: state.environment,
          } })
        })
        record = { client, scope: key, managed }
        sessions.set(session, record)
      }
      if (!record || record.scope !== key || record.managed !== managed) return { ok: false, error: 'UNBOUND' }
      if (method === 'remote.panel') return await record.client.panel(input, signal, parsed.data.choice) as JsonValue
      const request = z.object({ name: z.string(), args: z.unknown() }).strict().safeParse(input)
      if (!request.success || !managed) return { ok: false, error: 'NOT_ALLOWED' }
      return await record.client.tool(request.data.name, request.data.args, signal) as JsonValue
    },
    async releaseContext(id) { if (!sessions.get(id)?.managed) release(id) },
    async stop() { for (const id of sessions.keys()) release(id) },
  }
}
