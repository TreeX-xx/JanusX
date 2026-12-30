import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { Button, Input, InputGroup } from '@janusx/ui'
import { ChevronDown, Check } from 'lucide-react'
import type { ProviderSettings } from '@janusx/llm-core'
import { useI18n } from '@/i18n/useI18n'
import { channelModel, channelModels } from '../../../shared/llm-configuration'
import styles from './LlmConfiguration.module.css'

// An editable combobox: relay aliases not returned by /models are valid choices.
export function ChannelModelField({ provider, value, disabled, onChange }: {
  provider: ProviderSettings; value: string; disabled: boolean; onChange: (model: string) => void
}) {
  const { t } = useI18n('llm')
  const id = useId()
  const field = useRef<HTMLInputElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<CSSProperties>({})
  const [open, setOpen] = useState(false)
  const [filter, setFilter] = useState('')
  const [index, setIndex] = useState(-1)
  const models = channelModels(provider).filter(m => m.toLowerCase().includes(filter.toLowerCase()))
  const expanded = open && !disabled && models.length > 0
  const show = () => { setFilter(''); setIndex(-1); setOpen(true) }
  const choose = (model: string) => { onChange(model); setOpen(false); field.current?.focus() }
  useLayoutEffect(() => {
    if (!expanded) return
    const place = () => {
      const rect = field.current?.parentElement?.getBoundingClientRect()
      if (!rect || !rect.width) { setOpen(false); return }
      const below = window.innerHeight - rect.bottom
      const above = below < 185 && rect.top > below
      const maxHeight = Math.min(264, (above ? rect.top : below) - 12)
      if (maxHeight < 36 || rect.bottom < 0 || rect.top > window.innerHeight) { setOpen(false); return }
      setPosition({ left: rect.left, width: rect.width, maxHeight, ...(above
        ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }) })
    }
    const scroll = (event: Event) => { if (event.target !== menu.current) place() }
    place()
    window.addEventListener('scroll', scroll, true)
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('scroll', scroll, true)
      window.removeEventListener('resize', place)
    }
  }, [expanded])
  useLayoutEffect(() => {
    if (expanded && index >= 0) menu.current?.children[index]?.scrollIntoView({ block: 'nearest' })
  }, [expanded, index])
  return <div className={styles.field}>
    <label htmlFor={id}>{t('llm:configuration.model')}</label>
    <InputGroup>
      <Input id={id} role="combobox" ref={field} autoComplete="off" spellCheck={false} maxLength={256}
        aria-label={t('llm:configuration.model')} aria-expanded={expanded} aria-autocomplete="list"
        aria-controls={expanded ? id + '-menu' : undefined}
        aria-activedescendant={expanded && index >= 0 ? id + '-' + index : undefined}
        value={value} disabled={disabled} placeholder={t('llm:configuration.modelPlaceholder')}
        onClick={() => { if (!expanded) { show(); field.current?.select() } }}
        onBlur={() => setOpen(false)}
        onChange={e => {
          const query = e.target.value.trim()
          setFilter(query)
          setOpen(!channelModels(provider).includes(query))
          setIndex(-1)
          onChange(e.target.value)
        }}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false) }
          if (e.key === 'Enter' && expanded && models[index]) { e.preventDefault(); choose(models[index]!) }
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
          e.preventDefault()
          if (!expanded) { show(); setIndex(0); return }
          setIndex(i => e.key === 'ArrowDown' ? (i + 1) % models.length : i <= 0 ? models.length - 1 : i - 1)
        }} />
      <Button variant="ghost" size="icon" aria-label={t('llm:configuration.availableModels')} disabled={disabled}
        onMouseDown={e => e.preventDefault()} onClick={() => {
          field.current?.focus()
          if (expanded) setOpen(false)
          else show()
        }}><ChevronDown size={15} /></Button>
    </InputGroup>
    {expanded && createPortal(<div id={id + '-menu'} className={styles.modelMenu} ref={menu}
      role="listbox" aria-label={t('llm:configuration.availableModels')} style={position} onMouseDown={e => e.preventDefault()}>
      {models.map((model, i) => <Button variant="plain" role="option" tabIndex={-1} aria-selected={model === value}
        data-current={index === i} id={id + '-' + i} key={model} onClick={() => choose(model)}>
        <span>{model}</span>
        {model === channelModel(provider) && <small>{t('llm:configuration.defaultModel')}</small>}
        {model === value && <Check size={15} />}
      </Button>)}
    </div>, document.body)}
  </div>
}
