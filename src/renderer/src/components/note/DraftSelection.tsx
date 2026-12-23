import { Button } from '@janusx/ui'
import { terminalDraftSchema } from '@janusx/plugin-sdk'
import { AlignLeft, Copy, PencilLine, Quote, Sparkles } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { useI18n } from '@/i18n/useI18n'
import { GLOBAL_PANE_SCOPE } from '@/lib/workspace-front-surface'
import { useWorkspaceStore } from '@/stores/workspace'
import type { DraftCard } from '@/stores/draft-card'
import styles from './QuickNote.module.css'

type Pick = { text: string; x: number; top: number; bottom: number; edit?: HTMLElement }
type Action = 'quote' | 'polish' | 'summarize'

function currentAgent(state: ReturnType<typeof useWorkspaceStore.getState>, scope: string) {
  return state.terminals.find(row => row.id === state.activeTerminalId && row.workspaceId === state.activeWorkspaceId
    && (scope === GLOBAL_PANE_SCOPE || scope === row.workspaceId) && row.preset !== 'shell' && row.preset !== 'dsh'
    && row.exitCode == null && row.status !== 'error')
}

export function DraftSelection({ body, draft }: { body: RefObject<HTMLDivElement>; draft: DraftCard }) {
  const { t } = useI18n('terminal')
  const agent = useWorkspaceStore(state => currentAgent(state, draft.scopeId))
  const [pick, setPick] = useState<Pick>()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const bar = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const container = body.current
    if (!container) return
    const clear = () => setPick(undefined)
    const inspect = (event: Event) => {
      const target = event.target
      if (target instanceof Node && bar.current?.contains(target)) return
      if (event instanceof KeyboardEvent && event.key === 'Escape') { clear(); return }
      if (target instanceof HTMLTextAreaElement) {
        const text = target.value.slice(target.selectionStart, target.selectionEnd)
        const rect = target.getBoundingClientRect()
        const y = event instanceof MouseEvent ? event.clientY : rect.top + 16
        const x = event instanceof MouseEvent ? event.clientX : rect.left + rect.width / 2
        setPick(text.trim() ? { text, x, top: y - 10, bottom: y + 10 } : undefined)
        return
      }
      const selection = window.getSelection()
      if (!selection?.rangeCount || selection.isCollapsed || !selection.toString().trim()) { clear(); return }
      const range = selection.getRangeAt(0)
      const block = (node: Node) => (node instanceof Element ? node : node.parentElement)?.closest('[data-source-line]')
      const first = block(range.startContainer)
      const last = block(range.endContainer)
      if (!first || !last || !container.contains(first) || !container.contains(last)) { clear(); return }
      const rect = range.getBoundingClientRect()
      const edit = first === last ? first.querySelector<HTMLElement>('[data-edit-block]') ?? undefined : undefined
      setPick({ text: selection.toString(), top: rect.top, bottom: rect.bottom, x: rect.left + rect.width / 2, edit })
    }
    const outside = (event: Event) => {
      if (event.target instanceof Node && !bar.current?.contains(event.target)) clear()
    }
    container.addEventListener('pointerup', inspect)
    container.addEventListener('keyup', inspect)
    container.addEventListener('select', inspect)
    container.addEventListener('scroll', clear, true)
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('resize', clear)
    const resize = new ResizeObserver(clear)
    resize.observe(container)
    return () => {
      container.removeEventListener('pointerup', inspect)
      container.removeEventListener('keyup', inspect)
      container.removeEventListener('select', inspect)
      container.removeEventListener('scroll', clear, true)
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('resize', clear)
      resize.disconnect()
    }
  }, [body])
  useEffect(() => { setPick(undefined) }, [draft.content, agent?.id])
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => setMessage(''), 3200)
    return () => clearTimeout(timer)
  }, [message])
  useLayoutEffect(() => {
    const rect = body.current?.getBoundingClientRect()
    const el = bar.current
    if (!rect || !pick || !el) return
    const above = pick.top - rect.top - el.offsetHeight - 8
    el.style.top = Math.max(4, Math.min(above >= 4 ? above : pick.bottom - rect.top + 8, rect.height - el.offsetHeight - 4)) + 'px'
    el.style.left = Math.max(4, Math.min(pick.x - rect.left - el.offsetWidth / 2, rect.width - el.offsetWidth - 4)) + 'px'
  }, [pick, body, agent?.id])

  async function insert(action: Action) {
    if (!pick || busy) return
    const origin = bar.current
    const instruction = action === 'quote' ? '' : t(`terminal:note.${action}Prompt` as const) + '\n'
    const quoted = pick.text.replace(/\r\n?/g, '\n').replace(/^/gm, '> ')
    const prompt = instruction + (draft.title || t('terminal:note.untitled')) + '\n' + quoted
    setBusy(true)
    try {
      if (!agent) {
        await navigator.clipboard.writeText(prompt)
        setMessage(t('terminal:note.copied'))
      } else {
        const session = agent.conversationEnabled ? await window.electron.terminal.conversation(agent.id) : null
        const store = useWorkspaceStore.getState()
        const current = currentAgent(store, draft.scopeId)
        if (!origin || bar.current !== origin || current?.id !== agent.id || current.pid !== agent.pid || current.preset !== agent.preset
          || (agent.conversationEnabled && !session)) throw new Error('Session changed')
        const chat = session?.mode === 'conversation'
        const text = chat && current.conversationDraft ? current.conversationDraft + '\n\n' + prompt : prompt
        if (!terminalDraftSchema.safeParse({ text }).success) { setMessage(t('terminal:note.invalidSelection')); return }
        if (chat) store.updateTerminal(agent.id, { conversationDraft: text })
        else window.electron.terminal.input(agent.id, '\x1b[200~' + text + '\x1b[201~')
        setMessage(t('terminal:note.added', { name: agent.name }))
      }
    } catch { setMessage(t('terminal:note.selectionFailed')) }
    finally { setBusy(false); setPick(undefined) }
  }

  return <>
    {pick && <div className={styles.selection} ref={bar} role="group" aria-label={t('terminal:note.actions')}
      onMouseDown={event => event.preventDefault()} onKeyDown={event => { if (event.key === 'Escape') setPick(undefined) }}>
      {pick.edit && <Button variant="plain" title={t('terminal:note.editBlock')} aria-label={t('terminal:note.editBlock')}
        onClick={() => { pick.edit?.click(); setPick(undefined) }}><PencilLine /></Button>}
      <Button variant="plain" disabled={busy} title={agent?.name} onClick={() => void insert('quote')}>
        {agent ? <Quote /> : <Copy />}{t(agent ? 'terminal:note.reference' : 'terminal:note.copyQuote')}
      </Button>
      <Button variant="plain" disabled={busy} onClick={() => void insert('polish')}><Sparkles />{t(agent ? 'terminal:note.polish' : 'terminal:note.copyPolish')}</Button>
      <Button variant="plain" disabled={busy} onClick={() => void insert('summarize')}><AlignLeft />{t(agent ? 'terminal:note.summarize' : 'terminal:note.copySummary')}</Button>
    </div>}
    {message && <div role="status" className={styles.notice}>{message}</div>}
  </>
}
