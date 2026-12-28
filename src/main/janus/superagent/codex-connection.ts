// weave:agent-superagent-engines
import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { CodexManagedTransport, type CodexRpc } from '../../terminal/codex-managed-transport'
import { CODEX_EFFORTS, isCodexEffort, validCodexModel, type CodexStatus, type CodexUsageWindow } from '../../../shared/superagent-engine'

// Only the child process uses this route. Keep sign-in and credentials inside the CLI.
const origin = 'https://chatgpt.com/backend-api/'
const upstream = origin + 'codex'
type Subscription = Omit<Extract<CodexStatus, { state: 'ready' }>, 'state' | 'models' | 'effortsByModel' | 'defaultsByModel'>
export type Transport = Pick<CodexManagedTransport, 'call' | 'send' | 'stop'> & {
  subscription?: Subscription
  release?: (threadId?: string) => Promise<void>
}
export type CodexConnection = (
  receive: (message: CodexRpc) => void,
  fail: (message: string) => void,
  signal: AbortSignal,
) => Promise<Transport>

class SubscriptionError extends Error {
  constructor(
    readonly state: Exclude<CodexStatus['state'], 'ready'>,
    message: string,
  ) {
    super(message)
  }
}

export async function verifySubscription(transport: Transport): Promise<Subscription> {
  return (await checkSubscription(transport)).subscription
}
async function checkSubscription(transport: Transport) {
  const { config } = await transport.call('config/read', { includeLayers: false })
  if (
    config?.model_provider !== 'openai' ||
    config.openai_base_url !== upstream ||
    (config.chatgpt_base_url && config.chatgpt_base_url.replace(/\/?$/, '/') !== origin) ||
    config.model_providers?.openai?.base_url
  )
    throw new SubscriptionError(
      'route-unavailable',
      'Codex ChatGPT route is unavailable. Check your Codex configuration.',
    )
  const { account } = await transport.call('account/read', { refreshToken: false })
  if (account?.type !== 'chatgpt')
    throw new SubscriptionError('login-required', 'Sign in with ChatGPT using codex login before using SuperAgent.')
  const result: Subscription = {}
  if (['free', 'plus', 'pro', 'business', 'enterprise', 'edu', 'team', 'go'].includes(account.planType))
    result.plan = account.planType
  if (validCodexModel(config.model)) result.defaultModel = config.model
  if (isCodexEffort(config.model_reasoning_effort))
    result.reasoningEffort = config.model_reasoning_effort
  return { subscription: result, fileBacked: config.cli_auth_credentials_store === 'file' }
}

const launch: CodexConnection = async (receive, fail, signal) => {
  const [{ CliDetector }, { resolveCodexServerBinary }, { localSystem }, { managedCliEnv }] = await Promise.all([
    import('../../external-cli/cli-detector'),
    import('@janus-agent/janus-agent/superagent/native/codex-conversation'),
    import('../../platform/runtime-context'),
    import('../../external-cli/managed-paths'),
  ])
  const candidate = await new CliDetector('codex').findCandidate()
  if (!candidate) throw new SubscriptionError('missing-cli', 'Install Codex CLI and sign in with ChatGPT first.')
  signal.throwIfAborted()
  const env = { ...managedCliEnv() }
  for (const name of [
    'OPENAI_API_KEY',
    'CODEX_API_KEY',
    'OPENAI_BASE_URL',
    'CHATGPT_BASE_URL',
    'CODEX_CHATGPT_BASE_URL',
  ])
    delete env[name]
  const transport = new CodexManagedTransport(receive, fail)
  const stop = () => {
    void transport.stop().catch(() => {})
  }
  signal.addEventListener('abort', stop, { once: true })
  try {
    await transport.start({
      command: resolveCodexServerBinary(candidate.path),
      cwd: localSystem().home,
      env,
      args: [
        '-c',
        'model_provider="openai"',
        '-c',
        'forced_login_method="chatgpt"',
        '-c',
        'openai_base_url=' + JSON.stringify(upstream),
      ],
    })
    signal.throwIfAborted()
    return transport
  } catch (error) {
    await transport.stop()
    throw error
  } finally {
    signal.removeEventListener('abort', stop)
  }
}

// Only metadata is compared. Never open the credential file or copy its contents.
// Unknown / keychain-backed profiles and changed files are cold-started.
export async function codexProfileVersion() {
  const root = process.env.CODEX_HOME || join(homedir(), '.codex')
  const version = async (name: string) => {
    const info = await stat(join(root, name), { bigint: true })
    if (!info.isFile()) throw Error('Expected regular file')
    return [info.dev, info.ino, info.ctimeNs, info.mtimeNs, info.size].join('.')
  }
  try {
    const [login, settings] = await Promise.all([
      version('auth.json'),
      version('config.toml').catch((error) => {
        if (error?.code === 'ENOENT') return '-'
        throw error
      }),
    ])
    return [root, login, settings].join('|')
  } catch {
    return undefined
  }
}

interface Slot {
  started: number
  uses: number
  version?: string
  broken?: boolean
  timer?: ReturnType<typeof setTimeout>
  transport?: Transport
  receive?: Parameters<CodexConnection>[0]
  fail?: Parameters<CodexConnection>[1]
}

// One short-lived idle child. A lease is exclusive. Only a confirmed clean end
// can release it, and no native thread or callback follows the next lease.
export function createCodexConnections(launch: CodexConnection, version = codexProfileVersion) {
  const slots = new Set<Slot>()
  let idle: Slot | undefined
  let generation = 0

  function discard(slot: Slot) {
    slot.broken = true
    if (idle === slot) idle = undefined
    clearTimeout(slot.timer)
    slots.delete(slot)
    return slot.transport?.stop() ?? Promise.resolve()
  }
  function openSlot(slot: Slot, signal: AbortSignal) {
    return launch(
      (message) => {
        if (slot.receive) slot.receive(message)
        else if (message.id !== undefined) void discard(slot).catch(() => {})
      },
      (error) => {
        slot.broken = true
        if (slot.fail) slot.fail(error)
        else void discard(slot).catch(() => {})
      },
      signal,
    )
  }
  const connect: CodexConnection = async (receive, fail, signal) => {
    signal.throwIfAborted()
    const epoch = generation
    const current = await version()
    signal.throwIfAborted()
    const previous = idle
    idle = undefined
    if (previous) clearTimeout(previous.timer)
    const reusable =
      previous && !previous.broken && current && previous.version === current && Date.now() - previous.started < 180_000
    const slot: Slot = reusable ? previous : { started: Date.now(), uses: 0, version: current }
    if (previous && !reusable) await discard(previous).catch(() => {})
    signal.throwIfAborted()
    slots.add(slot)
    slot.receive = receive
    slot.fail = fail
    const abort = () => {
      void discard(slot).catch(() => {})
    }
    signal.addEventListener('abort', abort, { once: true })
    try {
      const transport = (slot.transport ??= await openSlot(slot, signal))
      signal.throwIfAborted()
      const { subscription, fileBacked } = await checkSubscription(transport)
      signal.throwIfAborted()
      if (slot.broken || generation !== epoch) throw Error('Codex connection changed. Please retry.')
      slot.uses++
      let finished = false
      const ensureActive = () => {
        if (finished || slot.broken) throw Error('Codex connection is closed')
      }
      return {
        subscription,
        call(method, params) {
          ensureActive()
          return transport.call(method, params)
        },
        send(message) {
          ensureActive()
          transport.send(message)
        },
        async stop() {
          if (finished) return
          finished = true
          await discard(slot)
        },
        async release(threadId) {
          if (finished) return
          finished = true
          slot.receive = slot.fail = undefined
          if (!fileBacked || !current || slot.uses >= 8 || slot.broken || epoch !== generation || idle)
            return discard(slot)
          if (threadId) {
            // A missing acknowledgement, including an old CLI, always retires the process.
            let timer: ReturnType<typeof setTimeout> | undefined
            try {
              const timeout = new Promise<null>((resolve) => {
                timer = setTimeout(() => resolve(null), 500)
              })
              const reply = await Promise.race([transport.call('thread/unsubscribe', { threadId }), timeout])
              if (reply?.status !== 'unsubscribed') return discard(slot)
            } catch {
              return discard(slot)
            } finally {
              clearTimeout(timer)
            }
          }
          if (slot.broken || idle || epoch !== generation || Date.now() - slot.started >= 180_000) return discard(slot)
          idle = slot
          slot.timer = setTimeout(() => {
            void discard(slot).catch(() => {})
          }, 45_000)
          slot.timer.unref?.()
        },
      }
    } catch (error) {
      await discard(slot).catch(() => {})
      throw error
    } finally {
      signal.removeEventListener('abort', abort)
    }
  }
  return {
    connect,
    async clear(all = false) {
      generation++
      const targets = all ? [...slots] : idle ? [idle] : []
      for (const slot of targets) slot.fail?.('Codex connection closed')
      await Promise.allSettled(targets.map(discard))
    },
  }
}

const connections = createCodexConnections(launch)
export const connect = connections.connect

async function discover<T>(open: CodexConnection, read: (transport: Transport) => Promise<T>): Promise<T> {
  const signal = AbortSignal.timeout(20_000)
  let usable = false
  let transport: Transport | undefined
  const stop = () => {
    void transport?.stop().catch(() => {})
  }
  try {
    transport = await open(
      () => {},
      () => {},
      signal,
    )
    signal.throwIfAborted()
    signal.addEventListener('abort', stop, { once: true })
    const value = await read(transport)
    signal.throwIfAborted()
    usable = true
    return value
  } finally {
    signal.removeEventListener('abort', stop)
    if (usable && transport?.release && !signal.aborted) await transport.release().catch(() => {})
    else await transport?.stop().catch(() => {})
  }
}

async function probeCodex(open: CodexConnection): Promise<CodexStatus> {
  try {
    return await discover<CodexStatus>(open, async (transport) => {
      const visible: CodexRpc[] = []
      const cursors = new Set<string>()
      let cursor: string | undefined
      do {
        const page = await transport.call('model/list', { limit: 100, ...(cursor && { cursor }) })
        for (const item of page.data) if (item && !item.hidden && validCodexModel(item.model)) visible.push(item)
        cursor = typeof page.nextCursor === 'string' ? page.nextCursor : undefined
        if (cursor && (cursors.has(cursor) || cursors.size >= 9)) throw Error('Invalid Codex catalog pagination')
        if (cursor) cursors.add(cursor)
      } while (cursor)
      const models = [...new Set(visible.map((item) => String(item.model)))]
      if (!models.length) return { state: 'unavailable' }
      const configured = transport.subscription?.defaultModel
      const defaults = visible.filter(item => isCodexEffort(item.defaultReasoningEffort) &&
        Array.isArray(item.supportedReasoningEfforts) && item.supportedReasoningEfforts.some((row: CodexRpc) => row?.reasoningEffort === item.defaultReasoningEffort))
      return {
        state: 'ready',
        ...(defaults.length && { defaultsByModel: Object.fromEntries(defaults.map(item => [item.model, item.defaultReasoningEffort])) }),
        ...transport.subscription,
        models,
        effortsByModel: Object.fromEntries(visible.map(item => {
          const levels = Array.isArray(item.supportedReasoningEfforts) ? item.supportedReasoningEfforts : []
          return [item.model, CODEX_EFFORTS.filter(level => levels.some((row: CodexRpc) => row?.reasoningEffort === level))]
        })),
        defaultModel: configured ?? visible.find((item) => item.isDefault)?.model,
      }
    })
  } catch (error) {
    return { state: error instanceof SubscriptionError ? error.state : 'unavailable' }
  }
}

// Keep usage out of the chat path. Return only the Codex bucket's validated windows,
// never the account, balance, reset offers or unrelated metered products.
export async function codexUsage(open: CodexConnection = connect) {
  return discover(open, async (transport) => {
    const result = await transport.call('account/rateLimits/read', {})
    const bucket = result.rateLimitsByLimitId?.codex ?? result.rateLimits
    if (!bucket || (bucket.limitId && bucket.limitId !== 'codex')) return []
    const windows: CodexUsageWindow[] = []
    for (const item of [bucket.primary, bucket.secondary]) {
      if (!item) continue
      const { usedPercent, windowDurationMins, resetsAt } = item
      if (
        !Number.isFinite(usedPercent) ||
        usedPercent < 0 ||
        usedPercent > 100 ||
        !Number.isSafeInteger(windowDurationMins) ||
        windowDurationMins <= 0
      )
        continue
      windows.push({
        usedPercent,
        windowDurationMins,
        ...(Number.isSafeInteger(resetsAt) && resetsAt > 0 && resetsAt <= 8_640_000_000_000 ? { resetsAt } : {}),
      })
    }
    return windows
  })
}

// Only share discovery results. Every model request still verifies the live CLI account and route.
export function createCodexCatalog(open: CodexConnection) {
  let pending: Promise<CodexStatus> | undefined
  let cached: { status: CodexStatus; expires: number } | undefined
  return (refresh = false): Promise<CodexStatus> => {
    if (pending) return pending
    if (!refresh && cached && cached.expires > Date.now()) return Promise.resolve(cached.status)
    pending = probeCodex(open)
      .then((status) => {
        cached = status.state === 'ready' ? { status, expires: Date.now() + 30_000 } : undefined
        return status
      })
      .finally(() => {
        pending = undefined
      })
    return pending
  }
}
let catalog = createCodexCatalog(connect)
export const codexStatus = (refresh = false) => catalog(refresh)
export function resetCodexConnections(all = false) {
  catalog = createCodexCatalog(connect)
  return connections.clear(all)
}

export async function codexModels(open?: CodexConnection) {
  const status = await (open ? probeCodex(open) : codexStatus())
  return status.state === 'ready' ? [...status.models] : []
}
