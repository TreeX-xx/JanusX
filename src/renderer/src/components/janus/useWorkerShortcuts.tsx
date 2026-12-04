import { ScrollArea } from '@janusx/ui'
import { useEffect, useState, type KeyboardEvent, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { PanelsTopLeft, X } from 'lucide-react'
import type { ConversationInputHandle } from '../ConversationInput'
import { workerShortcutLabel, type WorkerShortcut } from '../../../../shared/worker-shortcuts'
import styles from './WorkerShortcuts.module.css'
import { WorkerShortcutIcon } from './WorkerShortcutIcon'
import { conversationCapabilities, selectedConversationCapabilities, type ConversationCapability } from '../../../../shared/conversation-capabilities'

interface Choice { target: WorkerShortcut | { kind: 'capability'; id: ConversationCapability }; label: string; detail: string; disabled: boolean; aliases?: string }
export function useWorkerShortcuts(config: { workspaceId: string | null } | undefined, draft: string, setDraft: (value: string) => void, input: RefObject<ConversationInputHandle>, capabilities = false) {
  const { t } = useTranslation('janus')
  const [selected, select] = useState<WorkerShortcut>()
  const [choices, setChoices] = useState<Choice[]>([])
  const [error, setError] = useState(''), [loading, setLoading] = useState(false)
  const [dismissed, dismiss] = useState<string>(), [index, setIndex] = useState(0)
  const [caret, setCaret] = useState(0)
  useEffect(() => {
    if (!config && !capabilities) return
    const changed = () => setCaret(input.current?.selectionStart ?? 0)
    document.addEventListener('selectionchange', changed)
    return () => document.removeEventListener('selectionchange', changed)
  }, [config, input, capabilities])
  const end = input.current?.selectionStart ?? caret
  const prefix = draft.slice(0, end)
  const match = config || capabilities ? prefix.match(/(?:^|[\s，。；、\u3400-\u9fff])([#@])([^\s#@]*)$/) : null
  const trigger = match && (match[1] === '#' ? !/^\d/.test(match[2]) : config && !selected && prefix === draft && /^@/.test(draft)) ? match[1] : undefined
  const query = match ? match[2].toLowerCase() : ''
  const tagged = selectedConversationCapabilities(draft)
  const tools: Choice[] = trigger === '#' && capabilities ? conversationCapabilities.filter(id => !tagged.includes(id)).map(id => ({
    target: { kind: 'capability', id }, label: t(`terminal:conversation.capabilities.${id}`),
    detail: t(`terminal:conversation.capabilities.${id}Hint`), disabled: false, aliases: id === 'design' ? 'design preview 设计 预览' : 'figma',
  })) : []
  const visible = [...(config && !selected ? choices.filter(choice => trigger === '@' ? choice.target.kind === 'worker' : choice.target.kind === 'backend') : []), ...tools]
    .filter(choice => (choice.label + ' ' + (choice.aliases ?? '')).toLowerCase().includes(query))
  const open = !!trigger && draft !== dismissed && Boolean(visible.length || config && (loading || trigger === '@'))
  const workspaceId = config?.workspaceId
  const enabled = !!config
  const isDismissed = draft === dismissed
  useEffect(() => { if (!enabled) select(undefined) }, [enabled])
  useEffect(() => { setIndex(0) }, [query, trigger])
  useEffect(() => {
    if (!enabled || !trigger || isDismissed || selected) return
    let cancelled = false
    setLoading(true); setChoices([]); setError('')
    const api = window.electron.superAgent
    void (async () => {
      if (!api) throw new Error('Worker settings are unavailable')
      const policy = await api.workerPolicy()
      if (trigger === '#') return (['codex', 'claude'] as const).map(backend => ({ target: { kind: 'backend' as const, backend },
        label: backend === 'claude' ? 'Claude Code' : 'Codex', disabled: !policy.enabled.includes(backend),
        detail: !policy.enabled.includes(backend) ? t('shortcuts.disabled') : backend === policy.defaultBackend ? t('shortcuts.default') : t('shortcuts.enabled') }))
      if (!workspaceId) return []
      const [snapshot, workers] = await Promise.all([api.snapshot(workspaceId), api.workers(workspaceId)])
      return snapshot.works.filter(work => work.closedAt === null).map(work => {
        const execution = snapshot.executions.find(row => row.workId === work.id)
        const backend = execution ? execution.backend ?? 'codex' : work.workerBackend ?? policy.defaultBackend
        const worker = workers.find(row => row.workId === work.id)
        return { target: { kind: 'worker' as const, workId: work.id, workspaceId, title: work.title }, label: work.title,
          disabled: !policy.enabled.includes(backend) || worker?.phase === 'stopping',
          detail: `${backend === 'claude' ? 'Claude Code' : 'Codex'} · ${!policy.enabled.includes(backend) ? t('shortcuts.disabled') : worker ? t(`superagent.phase.${worker.phase}`) : t('shortcuts.resume')}` }
      })
    })().then(rows => { if (!cancelled) setChoices(rows) }).catch(value => { if (!cancelled) setError(String(value)) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [enabled, trigger, isDismissed, selected, workspaceId, t])
  const choose = (choice: Choice) => {
    if (choice.disabled || !match) return
    const range: [number, number] = [end - match[2].length - 1, end]
    if (choice.target.kind === 'capability') input.current?.insertCapability(choice.target.id, range)
    else if (choice.target.kind === 'backend') input.current?.insertEngine(choice.target.backend, range)
    else { select(choice.target); setDraft('') }
    dismiss(undefined)
    requestAnimationFrame(() => input.current?.focus())
  }
  const keyDown = (event: KeyboardEvent) => {
    if (!open || event.nativeEvent.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false
    if (!['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(event.key)) return false
    event.preventDefault(); event.stopPropagation()
    if (event.key === 'Escape') dismiss(draft)
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') setIndex(value => Math.max(0, Math.min(visible.length - 1, value + (event.key === 'ArrowDown' ? 1 : -1))))
    else if (visible[index]) choose(visible[index])
    return true
  }
  return { selected: config ? selected : undefined, clear: () => select(undefined), keyDown, open,
    control: config || capabilities ? <>
      {config && !selected && !draft && <small className={styles.hint}>{t('shortcuts.hint')}</small>}
      {selected && <div className={styles.selection} data-worker-selection>
        <span className={styles.tag} title={workerShortcutLabel(selected)}><WorkerShortcutIcon target={selected} /><span>{workerShortcutLabel(selected)}</span></span><small>{t(selected.kind === 'worker' ? 'shortcuts.directHint' : 'shortcuts.backendHint')}</small>
        <button type="button" aria-label={t('shortcuts.remove')} onClick={() => { select(undefined); requestAnimationFrame(() => input.current?.focus()) }}><X size={12} /></button>
      </div>}
      {open && <ScrollArea className={styles.menu} role="listbox" aria-label={t('shortcuts.choose')} data-worker-shortcuts>
        {!visible.length ? loading ? <div role="status">{t('shortcuts.loading')}</div> : error ? <div role="alert">{error}</div> : <div>{t('shortcuts.empty')}</div> : visible.map((choice, i) => <button type="button" role="option"
          key={choice.target.kind === 'capability' ? choice.target.id : workerShortcutLabel(choice.target) + (choice.target.kind === 'worker' ? choice.target.workId : '')} aria-selected={i === index} disabled={choice.disabled}
          onPointerDown={event => event.preventDefault()} onMouseEnter={() => setIndex(i)} onClick={() => choose(choice)}>
          <span className={styles.icon} aria-hidden="true">{choice.target.kind === 'capability' ? <PanelsTopLeft size={18} /> : <WorkerShortcutIcon target={choice.target} size={18} />}</span>
          <span className={styles.copy}><span className={styles.label}>{choice.label}</span><small>{choice.detail}</small></span>
        </button>)}
      </ScrollArea>}
    </> : null,
  }
}
