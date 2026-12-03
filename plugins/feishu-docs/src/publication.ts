export type Draft = { title: string; body: string; folder: string }
export type Phase = 'ready' | 'creating' | 'writing' | 'published'
export type Publication = Draft & { id: string; phase: Phase; documentId?: string; initialRevision?: number; appId?: string }
export type Account = { appId: string; appSecret: string }

export function folderTarget(input: string) {
  let url: URL
  try { url = new URL(input) } catch { throw new Error('invalid-folder') }
  const path = /^\/drive\/folder\/([A-Za-z0-9]+)\/?$/.exec(url.pathname)
  if (!path || url.protocol !== 'https:' || !/(^|\.)feishu\.cn$/i.test(url.hostname)
    || url.username || url.password || url.port) throw new Error('invalid-folder')
  return { token: path[1], url: url.origin + '/drive/folder/' + path[1], origin: url.origin }
}
export function normalizeDraft(input: Record<string, unknown>): Draft {
  const title = typeof input.title === 'string' ? input.title.trim() : ''
  const body = typeof input.body === 'string' ? input.body.replace(/\r\n?/g, '\n').trim() : ''
  const lines = body.split('\n')
  if (!title || title.length > 160 || !body || body.length > 24_000 || lines.length > 50 ||
    lines.some(line => line.length > 2000)) throw new Error('invalid-summary')
  return { title, body, folder: folderTarget(String(input.folder ?? '')).url }
}

const base = 'https://open.feishu.cn/open-apis'
export class FeishuRejection extends Error {}
async function post(path: string, data: unknown, signal: AbortSignal, token?: string) {
  const response = await fetch(base + path, {
    method: 'POST', redirect: 'error', signal,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify(data),
  })
  const payload = await response.json()
  if (!response.ok || payload.code !== 0) {
    const code = Number.isInteger(payload.code) ? payload.code : response.status
    if (response.status < 500 && typeof payload.code === 'number' && payload.code !== 0) {
      throw new FeishuRejection('feishu-' + code)
    }
    throw new Error('network')
  }
  return payload
}
export async function accessToken(account: Account, signal: AbortSignal): Promise<string> {
  const result = await post('/auth/v3/tenant_access_token/internal', { app_id: account.appId, app_secret: account.appSecret }, signal)
  if (typeof result.tenant_access_token !== 'string' || !result.tenant_access_token) throw new Error('invalid-account')
  return result.tenant_access_token
}
export async function createDocument(draft: Draft, token: string, signal: AbortSignal) {
  const result = await post('/docx/v1/documents', { title: draft.title, folder_token: folderTarget(draft.folder).token }, signal, token)
  const id = result.data?.document?.document_id
  if (typeof id !== 'string' || !/^[A-Za-z0-9]+$/.test(id)) throw new Error('missing-document')
  return { documentId: id, initialRevision: result.data.document.revision_id ?? 1 }
}
export async function writeDocument(pub: Publication, token: string, signal: AbortSignal) {
  const path = '/docx/v1/documents/' + pub.documentId + '/blocks/' + pub.documentId + '/children'
  const children = pub.body.split('\n').map(line => ({ block_type: 2, text: { elements: [{ text_run: { content: line || ' ' } }] } }))
  await post(path + '?document_revision_id=' + pub.initialRevision + '&client_token=' + pub.id, { index: -1, children }, signal, token)
}
