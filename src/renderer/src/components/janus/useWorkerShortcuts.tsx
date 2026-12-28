import { useEffect, useId, useState, type KeyboardEvent, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { BookOpen, Workflow, Clock3, GitBranch, Figma, PanelsTopLeft, X } from 'lucide-react'
import { ComposerSuggestions } from '../ComposerSuggestions'
import suggestionStyles from '../ComposerSuggestions.module.css'
import type { ConversationInputHandle } from '../ConversationInput'
import { workerShortcutLabel, type WorkerShortcut } from '../../../../shared/worker-shortcuts'
import styles from './WorkerShortcuts.module.css'
import { WorkerShortcutIcon } from './WorkerShortcutIcon'
import { conversationCapabilities, selectedConversationCapabilities, type ConversationCapability } from '../../../../shared/conversation-capabilities'

export interface PluginShortcut { kind: 'plugin'; id: 'notion' | 'mermaid'; label: string; open(): boolean }
interface Choice { target: WorkerShortcut | PluginShortcut | { kind: 'capability'; id: ConversationCapability }; label: string; detail: string; disabled: boolean; aliases?: string }
export function useWorkerShortcuts(config: ReadonlyArray<{ id: string; label: string }> | undefined, draft: string, setDraft: (value: string) => void, input: RefObject<ConversationInputHandle | HTMLTextAreaElement>, active: boolean, automationOnly = false, plugins: PluginShortcut[] = [], scenarios = false) {
  const { t } = useTranslation('janus')
  const listId = useId()
  const [selected, select] = useState<WorkerShortcut>()
  const [choices, setChoices] = useState<Choice[]>([])
  const [projectKnowledge, setProjectKnowledge] = useState(false)
  const [error, setError] = useState(''), [loading, setLoading] = useState(false)
  const [dismissed, dismiss] = useState<string>(), [index, setIndex] = useState(0)
  const [caret, setCaret] = useState(0)
  useEffect(() => {
    if (!active) return
    const changed = () => setCaret(input.current?.selectionStart ?? 0)
    document.addEventListener('selectionchange', changed)
    return () => document.removeEventListener('selectionchange', changed)
  }, [active, input])
  const end = input.current?.selectionStart ?? caret
  const prefix = draft.slice(0, end)
  const match = active ? prefix.match(/(?:^|[\s，。；、\u3400-\u9fff])([#@])([^\s#@]*)$/) : null
  const trigger = match?.[1] === '#' && !/^\d/.test(match[2]) ? '#'
    : match?.[1] === '@' && config && !selected && prefix === draft && /^@/.test(draft) ? '@' : undefined
  const query = match ? match[2].toLowerCase() : ''
  const tagged = selectedConversationCapabilities(draft)
  const tools: Choice[] = trigger === '#' ? conversationCapabilities.filter(id => {
    if (automationOnly) return id === 'automations' && /^#[^\s#]*$/.test(draft) && end === draft.length
    if (id === 'scenario') return scenarios && (!config || projectKnowledge) && !selected && !tagged.length
    if (tagged.includes('scenario')) return false
    if (id === 'automations') return !selected && !tagged.length
    return !tagged.includes('automations') && !tagged.includes(id)
  }).map(id => ({
    target: { kind: 'capability', id }, label: t(`terminal:conversation.capabilities.${id}`),
    detail: t(`terminal:conversation.capabilities.${id}Hint`), disabled: false, aliases: id === 'scenario' ? 'scenario 推演 蓝图 blueprint' : id === 'design' ? 'design preview 设计 预览' : id === 'automations' ? 'automation automations 自动化 任务 定时 提醒' : 'figma',
  })) : []
  if (trigger === '#' && !tagged.includes('automations') && !tagged.includes('scenario')) for (const target of plugins) {
    tools.push({ target, label: target.label, detail: t(`terminal:conversation.capabilities.${target.id}Hint`), disabled: false })
  }
  const visible = [...(config && !selected && !tagged.includes('automations') && !tagged.includes('scenario') ? choices.filter(choice => trigger === '@' ? choice.target.kind === 'worker' : choice.target.kind === 'backend') : []), ...tools]
    .filter(choice => (choice.label + ' ' + (choice.aliases ?? '')).toLowerCase().includes(query))
  const open = Boolean(trigger && draft !== dismissed && (visible.length || config && (loading || trigger === '@')))
  const activeIndex = Math.max(0, Math.min(index, visible.length - 1))
  const enabled = !!config
  const isDismissed = draft === dismissed
  useEffect(() => { if (!enabled) select(undefined) }, [enabled])
  useEffect(() => { dismiss(undefined) }, [draft])
  useEffect(() => { setIndex(0) }, [query, trigger])
  useEffect(() => {
    setProjectKnowledge(false)
    if (!enabled || !trigger || isDismissed || selected) return
    let cancelled = false
    setLoading(true); setChoices([]); setError('')
    const api = window.electron.superAgent
    void (async () => {
      if (!api) throw new Error('Worker settings are unavailable')
      const policy = await api.workerPolicy()
      if (!cancelled) setProjectKnowledge(policy.weave === true)
      if (trigger === '#') return (['codex', 'claude'] as const).map(backend => ({ target: { kind: 'backend' as const, backend },
        label: backend === 'claude' ? 'Claude Code' : 'Codex', disabled: !policy.enabled.includes(backend),
        detail: !policy.enabled.includes(backend) ? t('shortcuts.disabled') : backend === policy.defaultBackend ? t('shortcuts.default') : t('shortcuts.enabled') }))
      const projects = await Promise.allSettled(config.map(async workspace => {
        const [snapshot, workers] = await Promise.all([api.snapshot(workspace.id), api.workers(workspace.id)])
        return snapshot.works.filter(work => work.closedAt === null).map(work => {
          const execution = snapshot.executions.find(row => row.workId === work.id)
          const backend = execution ? execution.backend ?? 'codex' : work.workerBackend ?? policy.defaultBackend
          const worker = workers.find(row => row.workId === work.id)
          const phase = !policy.enabled.includes(backend) ? t('shortcuts.disabled') : worker ? t(`superagent.phase.${worker.phase}`) : t('shortcuts.resume')
          return { target: { kind: 'worker' as const, workId: work.id, workspaceId: workspace.id, title: work.title },
            label: work.title, aliases: workspace.label, disabled: !policy.enabled.includes(backend) || worker?.phase === 'stopping',
            detail: [config.length > 1 && workspace.label, backend === 'claude' ? 'Claude Code' : 'Codex', phase].filter(Boolean).join(' · ') }
        })
      }))
      const failure = projects.find(row => row.status === 'rejected')
      if (!cancelled && failure?.status === 'rejected') setError(String(failure.reason))
      return projects.flatMap(row => row.status === 'fulfilled' ? row.value : [])
    })().then(rows => { if (!cancelled) setChoices(rows) }).catch(value => { if (!cancelled) setError(String(value)) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [config, enabled, trigger, isDismissed, selected, t])
  const choose = (choice: Choice) => {
    if (choice.disabled || !match) return
    const range: [number, number] = [end - match[2].length - 1, end]
    const editor = input.current
    if (!editor) return
    if (choice.target.kind === 'plugin') {
      if (choice.target.open()) setDraft(draft.slice(0, range[0]) + draft.slice(end))
      return
    }
    if (editor instanceof HTMLTextAreaElement) {
      setDraft('#' + choice.label + ' ')
    } else if (choice.target.kind === 'capability') editor.insertCapability(choice.target.id, range)
    else if (choice.target.kind === 'backend') editor.insertEngine(choice.target.backend, range)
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
    else if (visible[activeIndex]) choose(visible[activeIndex])
    return true
  }
  return { selected: config ? selected : undefined, clear: () => select(undefined), keyDown, open,
    inputAria: open ? {
      'aria-autocomplete': 'list' as const,
      'aria-expanded': true,
      'aria-controls': listId,
      'aria-activedescendant': visible.length ? `${listId}-${activeIndex}` : undefined,
    } : undefined,
    control: <>
      {config && !selected && !draft && <small className={styles.hint}>{t('shortcuts.hint')}</small>}
      {selected && <div className={styles.selection} data-worker-selection>
        <span className={styles.tag} title={workerShortcutLabel(selected)}><WorkerShortcutIcon target={selected} /><span>{workerShortcutLabel(selected)}</span></span><small>{t(selected.kind === 'worker' ? 'shortcuts.directHint' : 'shortcuts.backendHint')}</small>
        <button type="button" aria-label={t('shortcuts.remove')} onClick={() => { select(undefined); requestAnimationFrame(() => input.current?.focus()) }}><X size={12} /></button>
      </div>}
      {open && trigger && <ComposerSuggestions data-worker-shortcuts trigger={trigger} listId={listId}
        label={t(trigger === '@' ? 'shortcuts.workers' : config && !selected ? 'shortcuts.toolsAndEngines' : 'terminal:conversation.capabilities.menu')}
        options={visible.map(choice => ({
          id: choice.target.kind === 'capability' || choice.target.kind === 'plugin' ? choice.target.id : choice.target.kind === 'worker' ? choice.target.workspaceId + ':' + choice.target.workId : choice.target.backend,
          label: choice.label,
          detail: choice.detail,
          disabled: choice.disabled,
          icon: choice.target.kind === 'plugin' ? choice.target.id === 'notion' ? <BookOpen size={15} /> : <Workflow size={15} />
            : choice.target.kind === 'capability'
            ? choice.target.id === 'scenario' ? <GitBranch size={15} /> : choice.target.id === 'automations' ? <Clock3 size={15} /> : choice.target.id === 'figma' ? <Figma size={15} /> : <PanelsTopLeft size={15} />
            : <WorkerShortcutIcon target={choice.target} size={15} />,
          run: () => choose(choice),
        }))}
        active={activeIndex} onActiveChange={setIndex} onDismiss={() => dismiss(draft)}
        status={!visible.length && <p className={suggestionStyles.message} role={error ? 'alert' : 'status'}>{loading ? t('shortcuts.loading') : error || t('shortcuts.empty')}</p>} />}
    </>,
  }
}
