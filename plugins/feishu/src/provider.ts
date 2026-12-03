import type {
  FeishuRemoteProviderConfig,
} from '@janusx/plugin-sdk/remote-notifications'
import type { CompanionCommand, CompanionRequestContext } from '@janusx/plugin-sdk/remote-notifications'
import type { CompanionTerminalMetadata } from '@janusx/plugin-sdk/remote-notifications'
import { basename } from 'node:path'
import type {
  RemoteNotificationEvent,
  RemoteNotificationProvider,
  RemoteProviderSendOptions,
} from '@janusx/plugin-sdk/remote-notifications'

const FEISHU_OPEN_API_BASE = 'https://open.feishu.cn/open-apis'

type ActionTokenIssuer = (
  context: Pick<CompanionRequestContext, 'provider' | 'operatorOpenId' | 'chatId' | 'threadId'>,
  terminalId: string,
  action: CompanionCommand['type'],
  expiresAt: number,
) => string | undefined | Promise<string | undefined>

let actionTokenIssuer: ActionTokenIssuer | undefined
let workspaceActionTokenIssuer: ((context: Pick<CompanionRequestContext, 'provider' | 'operatorOpenId' | 'chatId' | 'threadId'>, workspaceId: string, engine: 'claude' | 'codex' | 'opencode', expiresAt: number) => string | undefined | Promise<string | undefined>) | undefined

export function configureFeishuCardActionTokenIssuer(issuer?: ActionTokenIssuer): void {
  actionTokenIssuer = issuer
}
export function configureFeishuWorkspaceActionTokenIssuer(issuer?: typeof workspaceActionTokenIssuer): void {
  workspaceActionTokenIssuer = issuer
}

interface FeishuApiResponse {
  code?: number
  msg?: string
  data?: { chat_id?: string }
  tenant_access_token?: string
}

export class FeishuRemoteNotificationProvider implements RemoteNotificationProvider {
  readonly id = 'feishu' as const

  async send(
    event: RemoteNotificationEvent,
    config: FeishuRemoteProviderConfig,
    options: RemoteProviderSendOptions,
  ): Promise<void> {
    validateConfig(config)
    const card = await buildFeishuCard(event, config)

    if (config.mode === 'app') {
      await this.sendAppMessage(config, card, options)
      return
    }

    const response = await postJson<FeishuApiResponse>(
      config.webhookUrl.trim(),
      {
        msg_type: 'interactive',
        card,
      },
      options,
    )
    assertFeishuOk(response, 'send webhook')
  }

  async test(
    config: FeishuRemoteProviderConfig,
    options: RemoteProviderSendOptions,
  ): Promise<void> {
    await this.send(
      {
        id: `test:${Date.now()}`,
        engine: 'codex',
        type: 'attention',
        title: 'JanusX remote notification test',
        body: 'Feishu remote notification is configured correctly.',
        createdAt: new Date().toISOString(),
        severity: 'info',
      },
      config,
      options,
    )
  }

  async sendAppMessage(
    config: FeishuRemoteProviderConfig,
    card: unknown,
    options: RemoteProviderSendOptions,
  ): Promise<string | undefined> {
    const tokenResponse = await postJson<FeishuApiResponse>(
      `${FEISHU_OPEN_API_BASE}/auth/v3/tenant_access_token/internal`,
      {
        app_id: config.appId.trim(),
        app_secret: config.appSecret.trim(),
      },
      options,
    )
    assertFeishuOk(tokenResponse, 'get tenant access token')

    const token = tokenResponse.tenant_access_token
    if (!token) throw new Error('Feishu did not return tenant_access_token')

    const sendResponse = await postJson<FeishuApiResponse>(
      `${FEISHU_OPEN_API_BASE}/im/v1/messages?receive_id_type=${config.receiveIdType}`,
      {
        receive_id: config.receiveId.trim(),
        msg_type: 'interactive',
        content: JSON.stringify(card),
      },
      options,
      {
        Authorization: `Bearer ${token}`,
      },
    )
    assertFeishuOk(sendResponse, 'send message')
    return sendResponse.data?.chat_id
  }
}

function validateConfig(config: FeishuRemoteProviderConfig): void {
  if (config.mode === 'app') {
    if (!config.appId.trim()) throw new Error('Feishu app_id is required')
    if (!config.appSecret.trim()) throw new Error('Feishu app_secret is required')
    if (!config.receiveId.trim()) throw new Error('Feishu receive_id is required')
    return
  }

  if (!config.webhookUrl.trim()) throw new Error('Feishu webhook URL is required')
}

function assertFeishuOk(response: FeishuApiResponse, action: string): void {
  if (response.code === 0) return
  throw new Error(`Feishu ${action} failed: ${response.msg ?? `code ${response.code ?? 'unknown'}`}`)
}

async function postJson<T = unknown>(
  url: string,
  body: unknown,
  options: RemoteProviderSendOptions,
  headers: Record<string, string> = {},
): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs)
  const signal = options.signal ? AbortSignal.any([controller.signal, options.signal]) : controller.signal

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...headers,
      },
      body: JSON.stringify(body),
      signal,
      redirect: 'error',
    })
    const text = await response.text()
    const parsed = text ? JSON.parse(text) : {}

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${text || response.statusText}`)
    }

    return parsed as T
  } finally {
    clearTimeout(timer)
  }
}

export async function buildFeishuCard(
  event: RemoteNotificationEvent,
  config: FeishuRemoteProviderConfig,
): Promise<Record<string, unknown>> {
  const actions = await buildCardActions(event, config)
  return {
    config: {
      wide_screen_mode: true,
    },
    header: {
      template: headerTemplate(event),
      title: {
        tag: 'plain_text',
        content: event.title,
      },
    },
    elements: [
      {
        tag: 'div',
        text: {
          tag: 'lark_md',
          content: buildMarkdown(event),
        },
      },
      ...(actions.length ? [{ tag: 'action', actions }] : []),
      {
        tag: 'hr',
      },
      {
        tag: 'note',
        elements: [
          {
            tag: 'plain_text',
            content: 'JanusX Remote Notify',
          },
        ],
      },
    ],
  }
}

/** Card used by /terminals. Metadata is intentionally bounded and paths are reduced to a safe display form. */
export async function buildFeishuTerminalDiscoveryCard(
  input: unknown[],
  context: Pick<CompanionRequestContext, 'provider' | 'operatorOpenId' | 'chatId' | 'threadId'>,
  workspaces: Array<{ id: string; name: string; path: string }> = [],
): Promise<Record<string, unknown>> {
  const terminals = input.filter(isTerminalMetadata).slice(0, 50)
  const groups = new Map<string, CompanionTerminalMetadata[]>()
  for (const terminal of terminals) groups.set(terminal.workspaceId, [...(groups.get(terminal.workspaceId) ?? []), terminal])
  for (const workspace of workspaces) if (!groups.has(workspace.id)) groups.set(workspace.id, [])
  const elements: Record<string, unknown>[] = []
  if (!terminals.length) elements.push({ tag: 'div', text: { tag: 'plain_text', content: 'No live CLI terminals found.' } })
  for (const [workspaceId, entries] of groups) {
    const workspace = workspaces.find((item) => item.id === workspaceId)
    elements.push({ tag: 'div', text: { tag: 'lark_md', content: `**Workspace** ${workspace?.name ?? workspaceId}\n${safeWorkspace(workspace?.path ?? entries[0]?.cwd ?? workspaceId)}` } })
    const actions = []
    for (const terminal of entries) {
      const token = await actionTokenIssuer?.(context, terminal.terminalId, 'bind', Date.now() + 10 * 60 * 1000)
      if (!token) continue
      actions.push({ tag: 'button', type: 'primary', text: { tag: 'plain_text', content: `${terminal.engine} · ${terminal.terminalId.slice(0, 8)}` }, value: {
        janusx: 1, action: 'bind', terminalId: terminal.terminalId, token, ...(context.threadId ? { threadId: context.threadId } : {}),
      } })
    }
    if (workspace) for (const engine of ['claude', 'codex', 'opencode'] as const) {
      const token = await workspaceActionTokenIssuer?.(context, workspaceId, engine, Date.now() + 10 * 60 * 1000)
      if (!token) continue
      actions.push({ tag: 'button', text: { tag: 'plain_text', content: `新建 ${engine}` }, value: {
        janusx: 1, action: 'create-terminal', workspaceId, engine, token,
      } })
    }
    elements.push({ tag: 'action', actions })
  }
  return { config: { wide_screen_mode: true }, header: { template: 'blue', title: { tag: 'plain_text', content: 'JanusX terminals' } }, elements }
}

function isTerminalMetadata(value: unknown): value is CompanionTerminalMetadata {
  if (!value || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  return ['terminalId', 'engine', 'workspaceId', 'cwd'].every((key) => typeof item[key] === 'string' && String(item[key]).length > 0)
    && ['claude', 'codex', 'opencode'].includes(String(item.engine))
}

function safeWorkspace(cwd: string): string {
  return basename(cwd.replace(/[\\/]+$/, '')) || 'workspace'
}

async function buildCardActions(
  event: RemoteNotificationEvent,
  config: FeishuRemoteProviderConfig,
): Promise<Record<string, unknown>[]> {
  if (
    config.mode !== 'app'
    || !config.inboundControlEnabled
    || config.receiveIdType !== 'chat_id'
    || !config.receiveId.trim()
    || !event.terminalId
    || !actionTokenIssuer
    || config.allowedOpenIds.length !== 1
  ) return []

  const actionNames: Array<'bind' | 'stop' | 'approve' | 'reject'> = event.type === 'approval'
    ? ['bind', 'approve', 'reject', 'stop']
    : ['bind', 'stop']
  const actions = []
  for (const action of actionNames) {
    const token = await actionTokenIssuer?.(
      {
        provider: 'feishu',
        operatorOpenId: config.allowedOpenIds[0],
        chatId: config.receiveId.trim(),
      },
      event.terminalId!,
      action,
      Date.now() + config.actionTokenTtlMinutes * 60 * 1000,
    )
    if (!token) continue
    actions.push({
      tag: 'button',
      text: { tag: 'plain_text', content: actionLabel(action) },
      type: action === 'reject' || action === 'stop' ? 'danger' : action === 'approve' ? 'primary' : 'default',
      value: { janusx: 1, action, terminalId: event.terminalId, token },
    })
  }
  if (actions.length) actions.push(switchSessionButton())
  return actions
}

export function switchSessionButton() {
  return { tag: 'button', text: { tag: 'plain_text', content: '切换会话' }, value: { janusx: 1, action: 'terminals' } }
}

function actionLabel(action: 'bind' | 'stop' | 'approve' | 'reject'): string {
  return { bind: '继续此会话', stop: '停止任务', approve: '批准', reject: '拒绝' }[action]
}

function headerTemplate(event: RemoteNotificationEvent): string {
  switch (event.severity) {
    case 'success':
      return 'green'
    case 'warning':
      return 'orange'
    case 'error':
      return 'red'
    default:
      return 'blue'
  }
}

function buildMarkdown(event: RemoteNotificationEvent): string {
  const lines = [
    `**Event**: ${event.type}`,
    `**Agent**: ${event.engine}`,
    `**Time**: ${formatTime(event.createdAt)}`,
    `**Message**: ${escapeMarkdown(event.body)}`,
  ]

  if (event.terminalId) lines.push(`**Terminal**: ${event.terminalId}`)
  if (event.workspacePath) lines.push(`**Workspace**: ${escapeMarkdown(event.workspacePath)}`)

  return lines.join('\n')
}

function formatTime(value: string): string {
  const timestamp = Date.parse(value)
  if (!Number.isFinite(timestamp)) return value
  return new Date(timestamp).toLocaleString()
}

function escapeMarkdown(value: string): string {
  return value.replace(/\r?\n/g, ' ').trim()
}
