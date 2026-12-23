import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown } from 'lucide-react'
import { useOutsidePress } from '@/hooks/useOutsidePress'
import type { ConversationSnapshot } from '../../../shared/conversation-display'
import type { SideChatSettings } from '../../../shared/conversation-side-chat'
import { rememberModel, useModelPicker } from './useModelPicker'
import { ComposerOptions, ComposerOptionTrigger, composerEfforts, composerModelProviders, composerModelChoices, composerOptionIndex } from './ComposerOptions'
import { EffortGlyph, effortToneClass } from './ReasoningEffort'
import styles from './ConversationSideChat.module.css'

export type SideChatPanel = 'model' | 'effort' | null

// weave:workbench-conversation-native-chat
// These choices belong only to the child. Never dispatch settings on the terminal controller.
export function SideChatControls({ snapshot, selection, panel, setPanel, onSelect, disabled }: {
  snapshot: ConversationSnapshot; selection: SideChatSettings; panel: SideChatPanel
  setPanel(panel: SideChatPanel): void; onSelect(value: SideChatSettings): void; disabled: boolean
}) {
  const { t } = useTranslation('terminal')
  const id = useId()
  const menu = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const modelButton = useRef<HTMLButtonElement>(null)
  const effortButton = useRef<HTMLButtonElement>(null)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const { model, effort } = selection
  const current = snapshot.models.find(row => row.model === model)
  const available = snapshot.capabilities.settings && snapshot.models.length > 0
  const locked = disabled || snapshot.modelsLoading || !!snapshot.modelsError || !available
  const trigger = panel === 'model' ? modelButton : effortButton
  const close = () => setPanel(null)
  useOutsidePress(!!panel, target => !!(menu.current?.contains(target) || trigger.current?.contains(target)), close)
  useEffect(() => { if (locked) setPanel(null) }, [locked, setPanel])
  useEffect(() => { if (panel === 'effort') list.current?.focus() }, [panel])
  const select = (model: string, effort: string | null) => {
    if (locked) return
    close()
    onSelect({ model, effort })
    if (panel === 'model') rememberModel(snapshot.engine, model)
  }
  const effortLabel = (value: string | null) => value && value !== 'default'
    ? t(`conversation.efforts.${value}`, { defaultValue: value }) : t('conversation.defaultEffort')
  const efforts = composerEfforts(snapshot, current)
  const providers = composerModelProviders(snapshot)
  const modelPicker = useModelPicker(snapshot.engine, panel === 'model'
    ? composerModelChoices(snapshot.models, providers, model, effort, !locked, select) : [], query, panel === 'model')
  const options = panel === 'model' ? modelPicker.options
    : panel === 'effort' ? efforts.map(row => ({ id: row.effort, label: effortLabel(row.effort), description: '', selected: effort === row.effort, run: () => select(model, row.effort) })) : []
  const selected = options.findIndex(row => row.selected)
  useEffect(() => { setActive(query ? 0 : Math.max(0, selected)) }, [panel, query, selected])
  const toggle = (next: SideChatPanel) => { setQuery(''); setPanel(panel === next ? null : next) }

  if (!available) return <span title={model}>{model}</span>
  return <>
    {panel && <ComposerOptions key={panel} id={id} kind={panel} title={t(`conversation.picker.${panel}`)} containerRef={menu}
      models={panel === 'model' ? modelPicker : undefined}
      options={options} active={active} onActiveChange={setActive} listRef={list} focusList={panel === 'effort'} autoFocus
      search={panel === 'model' ? { value: query, onChange: setQuery, label: t('conversation.searchOptions'), placeholder: t('conversation.searchModels') } : undefined}
      emptyMessage={t('model:empty.noResultsTitle')} onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return
        const next = composerOptionIndex(event.key, active, options.length, panel === 'effort')
        if (next !== undefined) { event.preventDefault(); setActive(next) }
        if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); options[Math.min(active, options.length - 1)]?.run() }
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); trigger.current?.focus() }
        if (event.key === 'Tab') close()
      }} />}
    <ComposerOptionTrigger ref={modelButton} title={model} aria-label={t('conversation.chooseModel')} disabled={locked}
      aria-expanded={panel === 'model'} aria-controls={panel === 'model' ? id : undefined} onClick={() => toggle('model')}>
      {providers.length > 1 && current?.provider && <small title={current.provider.name}>{current.provider.name}</small>}
      <span>{current?.displayName || model}</span><ChevronDown size={12} aria-hidden="true" />
    </ComposerOptionTrigger>
    {!!efforts.length && <ComposerOptionTrigger ref={effortButton} title={effortLabel(effort)} aria-label={t('conversation.chooseEffort')}
      className={`${styles.effort} ${effortToneClass(effort)}`} disabled={locked} aria-expanded={panel === 'effort'}
      aria-controls={panel === 'effort' ? id : undefined} onClick={() => toggle('effort')}>
      <EffortGlyph effort={effort} /><span>{effortLabel(effort)}</span><ChevronDown size={12} aria-hidden="true" />
    </ComposerOptionTrigger>}
  </>
}
