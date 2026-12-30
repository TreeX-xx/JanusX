// weave:agent-superagent-project-knowledge — the host owns paths, metadata and revision checks.
import { parseDocument } from 'yaml'
import { z } from 'zod'
import { isWeaveDocumentPath, type WeaveChange, type WeaveDocumentKind } from '../../../shared/weave-document'

const key = z.string().max(128).regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/)
const text = z.string().max(64_000).refine(value => !!value.trim() && !value.includes('\0'))
export const documentParameters = z.object({
  action: z.enum(['create', 'append', 'replace']),
  ref: key.describe('Stable topic id. For a new topic choose a unique lowercase kebab-case id.'),
  module: key.optional().describe('Creation only. Existing module id from weave_list, not a path.'),
  title: z.string().trim().min(1).max(160).regex(/^[^\r\n\0]+$/).optional().describe('New topic title without #.'),
  kind: z.enum(['idea', 'draft', 'decision', 'requirement']).optional().describe('New topics default to draft. Omit for edits unless explicitly adopting a draft.'),
  version: z.string().regex(/^[a-f0-9]{64}$/).optional().describe('For edits, current weave_get hash of the whole topic.'),
  original: text.optional().describe('For replace only, a unique verbatim excerpt from the Markdown body.'),
  body: text.describe('New Markdown body, addition or replacement only. No YAML header or document title.'),
}).strict()

export type WeaveInvoke = (name: string, args: Record<string, unknown>) => Promise<unknown>
const page = z.object({ path: z.string(), hash: z.string(), text: z.string(), next: z.string().optional() })
const list = z.object({ items: z.array(z.object({ ref: z.string(), title: z.string().optional() })), next: z.string().optional() })

// A discussion can precede the request in the same sentence. Never treat a plain mention as a save.
export function requestsWeaveDocument(input: string) {
  const request = input.trim().replace(/(?:暂不|先不|不用|不要|不必|不)(?:现在|直接|立即)?(?:实施|执行|开发|实现|派工|做|改代码)/g, '')
  if (/[只仅](?:是)?(?:讨论|聊聊|分析|看看)|只读|\bdiscussion only\b/i.test(request)) return false
  if (/(?:不要|不用|别|无需|禁止|不必|不想|不许|不允许|不需要|不)(?:再|直接|自动|先|把[^，。！？\n]{0,48}|帮我|使用\s*weave|用脉络)?\s*(?:写|记|存|保存|更新|修改|补充|维护|归档)|\b(?:do not|don't|never|without)\s+(?:save|record|writ|edit|updat|stor)/i.test(request)) return false
  if (/^(?:请问|怎么|如何|为什么|是否|能否|查看|查找|查询|搜索|看看|回顾|what|why|how\b|show\b|find\b)|(?:吗|呢|[?？])\s*[?？]?\s*$/i.test(request)) return false
  if (/(?:进度|验收结果|验收证据|测试结果|运行日志|会话记录|工作流模板|备忘录|\b(?:progress|evidence|memo)\b)/i.test(request) && !/方案|想法|决策|草稿|\b(?:plan|idea|decision)\b/i.test(request)) return false
  const subject = /脉络|weave|项目知识|方案|想法|决定|决策|结论|需求|草稿|刚才|刚刚|讨论结果|这次讨论|\b(?:idea|plan|proposal|decision|requirement|discussion|project knowledge)s?\b/i
  const save = /记(?:录)?(?:下来|下|到|入|一下|起来|为)|写入|存(?:入|到|为|成|下|一下)|保存|归档|沉淀|记录(?!的|过|中|里|列表)|补充到|追加到|写进|\b(?:save|record|capture|document|append|store|log|write)\b/i
  const update = /修改|更新|修订|补充|完善|维护|编辑|新建|新增|创建|追加|补上|改成|改为|转为|转成|\b(?:edit|revise|update|create)\b/i
  const target = /脉络|weave|项目知识|原方案|已有方案|方案文档|原来的方案|原有方案|原决策|草稿|\b(?:original|existing) plan\b/i
  return (subject.test(request) && save.test(request)) || (update.test(request) && target.test(request)) ||
    /^(?:(?:请|帮我|麻烦|先|只|直接|就|把这个|把这条|把这段|把它)\s*)*(?:记(?:录)?(?:下来|下|一下|起来)|保存下来)(?:吧|[，。！,!\s]|$)/.test(request)
}

// Preserve explicit combined requests, e.g. "save the decision and implement it".
export function includesOtherWork(input: string) {
  const text = input.replace(/(?:先不|暂不|别|不用|不要|不必|不)(?:直接|立即)?(?:实施|执行|开发|实现|派工|改代码)|\b(?:don't|do not|without) (?:implement|execute|dispatch)\w*/gi, '')
  return /实施|执行|开发|实现|派工|改代码|修改代码|落地|修复|安装|部署|提交|推送|启动|验收|测试|运行|(?:新建|安排|调整)(?:编排|工作流)|\b(?:implement|execute|build|dispatch|run|deploy|test|commit|fix|install)\b/i.test(text)
}

async function readTopic(invoke: WeaveInvoke, ref: string) {
  let part = page.parse(await invoke('weave_get', { ref }))
  const { path, hash } = part
  const seen = new Set<string>()
  let full = part.text
  while (part.next) {
    if (seen.has(part.next) || full.length > 512_000) throw Error('Incomplete Weave topic.')
    seen.add(part.next)
    part = page.parse(await invoke('weave_get', { ref, cursor: part.next }))
    if (part.hash !== hash || part.path !== path) throw Error('The topic changed while reading it.')
    full += part.text
  }
  if (full.length > 512_000) throw Error('This topic is too large to review here.')
  return { path, hash, text: full }
}

function splitTopic(topic: Awaited<ReturnType<typeof readTopic>>, ref: string) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(topic.text)
  if (!match) throw Error('Missing Weave topic header.')
  const header = parseDocument(match[1])
  if (header.errors.length || header.get('id') !== ref || header.get('state') === 'retired') throw Error('Invalid or retired Weave topic.')
  return { header, prefix: match[0], body: topic.text.slice(match[0].length) }
}

function stageOf(role: unknown, state: unknown): WeaveChange['stage'] {
  if (role === 'idea') return 'idea'
  if (state !== 'confirmed') return 'draft'
  return role === 'decision' || role === 'requirement' ? role : 'topic'
}

function metadata(kind: WeaveDocumentKind) {
  return { role: kind === 'draft' ? undefined : kind, state: kind === 'idea' || kind === 'draft' ? 'draft' : 'confirmed' }
}

async function checkTitle(invoke: WeaveInvoke, title: string) {
  const normalize = (name: string) => name.normalize('NFKC').toLowerCase().replace(/\s/g, '')
  const seen = new Set<string>()
  let cursor: string | undefined
  do {
    const data = list.parse(await invoke('weave_list', { query: title, ...(cursor && { cursor }) }))
    const match = data.items.find(row => row.title && normalize(row.title) === normalize(title))
    if (match) throw Error('A matching topic already exists. Read it before editing: ' + match.ref)
    cursor = data.next
    if (cursor && seen.has(cursor)) throw Error('Incomplete Weave search.')
    if (cursor) seen.add(cursor)
  } while (cursor)
}

export async function prepareDocument(args: z.infer<typeof documentParameters>, root: string, invoke: WeaveInvoke) {
  const { action, ref, kind, original, version } = args
  const content = args.body.trim()
  if (/^---\s*(?:\n|$)/.test(content) || /^#\s/m.test(content)) throw Error('Omit the document header and use ## for sections.')
  let path: string, title: string, proposal: string, stage: WeaveChange['stage']
  let previous: string | undefined
  if (action === 'create') {
    if (!args.module || !args.title || original || version || ref === 'module') throw Error('Create requires a module, a new ref and a title.')
    const owner = await readTopic(invoke, args.module)
    if (!owner.path.endsWith('/module.md') || splitTopic(owner, args.module).header.get('role') !== 'module') throw Error('Select a Weave module first.')
    title = args.title
    await checkTitle(invoke, title)
    path = owner.path.slice(0, -'module.md'.length) + ref + '.md'
    stage = kind ?? 'draft'
    const { role, state } = metadata(stage)
    proposal = ['---', 'id: ' + ref, ...(role ? ['role: ' + role] : []), 'state: ' + state, '---', '# ' + title, '', content, ''].join('\n')
  } else {
    if (!version || args.module || args.title || (action === 'replace') !== !!original) throw Error('Use the original topic hash and provide original only for replace.')
    const topic = await readTopic(invoke, ref)
    if (topic.hash !== version) throw Error('Topic changed. Read the current topic before editing.')
    path = topic.path
    const { header, prefix, body } = splitTopic(topic, ref)
    const heading = /^(?:\s*)#\s+([^\r\n]+)(?:\r?\n|$)/.exec(body)
    if (!heading || header.get('role') === 'module') throw Error('Select an individual plan or topic.')
    title = heading[1].trim()
    const eol = prefix.startsWith('---\r\n') ? '\r\n' : '\n'
    const value = content.replace(/\r?\n/g, eol)
    let front = prefix
    stage = stageOf(header.get('role'), header.get('state'))
    if (kind && kind !== stage) {
      if (!['idea','draft'].includes(stage) || !['decision','requirement'].includes(kind)) throw Error('Only an explicitly adopted draft can change kind.')
      header.set('role', kind)
      header.set('state', 'confirmed')
      front = ['---', header.toString({ lineWidth: 0 }).trimEnd(), '---', ''].join('\n').replace(/\r?\n/g, eol)
      stage = kind
    }
    if (original) {
      previous = original.replace(/\r?\n/g, eol)
      const index = body.indexOf(previous, heading[0].length)
      if (index < 0 || index !== body.lastIndexOf(previous)) throw Error('Match one unique, current body excerpt.')
      proposal = front + body.slice(0, index) + value + body.slice(index + previous.length)
    } else {
      if (body.includes(value)) throw Error('This text is already in the topic.')
      proposal = front + body + (body.endsWith(eol) ? eol : eol + eol) + value + eol
    }
    if (proposal === topic.text) throw Error('No change to record.')
  }
  if (!isWeaveDocumentPath(path)) throw Error('Invalid Weave document path.')
  if (proposal.length > 512_000) throw Error('This topic would be too large to verify.')
  const change: WeaveChange = { root, path, ref, title, previous, stage, detail: content, document: { action, text: proposal } }
  return { path, text: proposal, change, title }
}

export async function verifyDocument(invoke: WeaveInvoke, ref: string, path: string, hash: string, text: string) {
  const after = await readTopic(invoke, ref)
  if (after.path !== path || after.hash !== hash || after.text !== text) throw Error('Weave readback does not match the approved document.')
}
