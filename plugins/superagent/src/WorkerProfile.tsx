import { useEffect, useState, type ReactNode } from 'react'
import { Button, Input, Select, SettingsCheckbox, SettingsRow, settingsStyles as styles, type SelectOption } from '@janusx/ui'
import { Check, RefreshCw } from 'lucide-react'
import type { Backend, SettingsCall } from './WorkerSettings'

export type Profile = { model: string | null; effort: string | null }
const efforts = {
  none: ['None', '无'], minimal: ['Minimal', '最低'], low: ['Low', '低'], medium: ['Medium', '中'],
  high: ['High', '高'], xhigh: ['Extra high', '极高'], max: ['Maximum (max)', '最大（max）'], ultra: ['Ultra', '超强（ultra）'],
  persistent: ['Persistent', '持久（persistent）'],
}

type Model = { model: string; isDefault: boolean; defaultEffort: string | null; efforts: string[] }
type Props = {
  detailed?: boolean
  backend: Backend; enabled: boolean; isDefault: boolean; zh: boolean
  call: SettingsCall; profile: Profile; resetKey: number
  onProfile(profile: Profile): void; onDefault(): void; onEnable(enabled: boolean): void
}

export function WorkerProfile({ backend, detailed, enabled, isDefault, zh, call, profile, resetKey, onProfile, onDefault, onEnable }: Props) {
  const [rows, setRows] = useState<Model[]>([])
  const [models, setModels] = useState<string[]>([])
  const [catalog, setCatalog] = useState<'loading' | 'ready' | 'error'>('loading')
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    let active = true
    setCatalog('loading')
    call('settings.models', detailed ? { backend, details: true } : backend).then(result => {
      if (!active) return
      const options = detailed ? result as Model[] : []
      setRows(options)
      setModels([...new Set(detailed ? options.map(row => row.model) : result as string[])])
      setCatalog('ready')
    }).catch(() => { if (active) setCatalog('error') })
    return () => { active = false }
  }, [backend, call, revision, detailed])

  const text = (en: string, cn: string) => zh ? cn : en
  const name = backend === 'codex' ? 'Codex' : 'Claude Code'
  const disabled = !enabled
  const selected = rows.find(row => profile.model ? row.model === profile.model : row.isDefault)
  const known = detailed && catalog === 'ready' && !!selected
  const levels = known ? selected.efforts : detailed ? [] : Object.keys(efforts).filter(level => level !== 'persistent' || backend === 'codex')
  const effortName = (id: string) => efforts[id as keyof typeof efforts]?.[zh ? 1 : 0] ?? id
  const unsupported = known && !!profile.effort && !levels.includes(profile.effort)
  return <section className="worker-profile" aria-label={name}>
    <header className="engine-header">
      <div className="engine-identity">
        <h4>{name}</h4>
        <Button size="small" variant={isDefault ? 'tab' : 'ghost'} aria-pressed={isDefault} onClick={onDefault}>
          {isDefault && <Check size={13} aria-hidden="true" />}
          {isDefault ? text('Default', '默认执行') : text('Set as default', '设为默认')}
        </Button>
      </div>
      <label className="engine-enable">{text('Enabled', '启用')}
        <SettingsCheckbox aria-label={text('Enable ', '启用 ') + name} checked={enabled} disabled={isDefault}
          onChange={event => onEnable(event.target.checked)} /></label>
    </header>
    <Choice key={'model-' + resetKey} id={'worker-model-' + backend} label={text('Default model', '默认模型')} zh={zh} disabled={disabled}
      value={profile.model} options={models.map(value => ({ value, label: value }))}
      onChange={model => onProfile({ model, effort: model === profile.model ? profile.effort : null })}
      action={<Button variant="ghost" size="icon" disabled={catalog === 'loading'} aria-label={text('Refresh models', '刷新模型')}
        onClick={() => setRevision(n => n + 1)}><RefreshCw size={15} /></Button>}>
      {(catalog !== 'ready' || !models.length) && <span className={styles.hint} role="status">{catalog === 'error' ?
        text('Models unavailable. Try refreshing.', '模型目录不可用，请尝试刷新。') : catalog === 'loading' ?
        text('Loading models…', '正在加载模型…') : text('No models returned by the CLI.', 'CLI 未返回模型。')}</span>}
    </Choice>
    <Choice key={'effort-' + resetKey + '-' + profile.model} id={'worker-effort-' + backend} label={text('Reasoning effort', '推理强度')} zh={zh} disabled={disabled}
      value={profile.effort} manual={!known} options={levels.map(value => ({ value, label: effortName(value) }))}
      onChange={effort => onProfile({ ...profile, effort })}>
      {unsupported ? <span className={styles.hint} role="alert">{text('Unsupported effort. Choose another level.', '该模型不支持当前强度，请重新选择。')}</span>
        : known && profile.model && selected.defaultEffort && <span className={styles.hint}>{text('Model default: ', '模型默认强度为') + effortName(selected.defaultEffort)}</span>}
      {!unsupported && backend === 'codex' && (profile.effort === 'ultra' || profile.effort === 'persistent') &&
        <span className={styles.hint}>{text('Codex controls delegation in Ultra and long-running work in Persistent.', '超强模式的任务委派和持久模式的长任务行为由 Codex 控制。')}</span>}
    </Choice>
  </section>
}

type ChoiceProps = {
  manual?: boolean
  id: string; label: string; zh: boolean; disabled: boolean; value: string | null
  options: SelectOption[]; onChange(value: string | null): void; action?: ReactNode; children?: ReactNode
}

// Native catalogs can be offline or omit a user-defined model. Keep manual IDs editable.
function Choice({ manual = true, id, label, zh, disabled, value, options, onChange, action, children }: ChoiceProps) {
  const [custom, setCustom] = useState(false)
  const native = { value: '', label: zh ? '原生默认' : 'Native default' }
  const choices: SelectOption[] = [native, ...options]
  if (value && !options.some(option => option.value === value)) choices.push({ value, label: value, disabled: !manual })
  const other = { value: ':custom', label: zh ? '自定义…' : 'Custom…' }
  return <SettingsRow className="profile-field">
    <div className={styles.label}>
      <label className={styles.labelText} htmlFor={id}>{label}</label>
      {children}
    </div>
    <div className="profile-control">
      <div className="profile-select">
        <Select id={id} role="combobox" ariaLabel={label} value={manual && custom ? other.value : value ?? ''} options={manual ? [...choices, other] : choices}
          disabled={disabled} onChange={next => {
            setCustom(next === other.value)
            if (next !== other.value) onChange(next || null)
          }} />
        {action}
      </div>
      {manual && custom && <Input aria-label={label + ' ID'} disabled={disabled} value={value ?? ''} onChange={event => onChange(event.target.value || null)}
        onBlur={event => {
          const trimmed = event.target.value.trim() || null
          if (trimmed !== value) onChange(trimmed)
        }} />}
    </div>
  </SettingsRow>
}
