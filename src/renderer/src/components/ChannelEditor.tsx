import { useEffect, useId, useRef, useState } from 'react'
import { Button as SettingsButton, Input as SettingsInput, InputGroup, SettingsFooter, Textarea as SettingsTextarea } from '@janusx/ui'
import { ArrowLeft, Eye, EyeOff, Network, Plug, Plus, RefreshCw, X } from 'lucide-react'
import type { ProviderSettings } from '@janusx/llm-core'
import { SettingsCheckbox } from './ui/SettingsCheckbox'
import { authTypeForProtocol, channelModel, channelProtocol, supportsChannel, type ChannelProtocol, type LlmConsumer } from '../../../shared/llm-configuration'
import { useI18n } from '@/i18n/useI18n'
import { diagnostic, ProbeRow, useCheckMessage, useModelChecks } from './ModelVerification'
import { EXTERNAL_CLI_TOOL_ICONS } from '@/lib/cli-tool-icons'
import deepseekIcon from '@/assets/icons/providers/deepseek-color.svg'
import qwenIcon from '@/assets/icons/providers/qwen-color.svg'
import moonshotIcon from '@/assets/icons/providers/moonshot.svg'
import vertexIcon from '@/assets/icons/providers/googlecloud-color.svg'
import { Select } from './ui/Select'
import styles from './LlmConfiguration.module.css'

const PRESETS: Array<{ id: string; name: string; url: string; protocol: ChannelProtocol; official?: boolean; icon?: string; monochrome?: boolean }> = [
  { id: 'openai', name: 'OpenAI', url: 'https://api.openai.com/v1', protocol: 'responses', official: true, icon: EXTERNAL_CLI_TOOL_ICONS.codex, monochrome: true },
  { id: 'openai-chat', name: 'OpenAI · Chat Completions', url: 'https://api.openai.com/v1', protocol: 'openai', official: true, icon: EXTERNAL_CLI_TOOL_ICONS.codex, monochrome: true },
  { id: 'anthropic', name: 'Anthropic', url: 'https://api.anthropic.com', protocol: 'anthropic', official: true, icon: EXTERNAL_CLI_TOOL_ICONS.claude },
  { id: 'deepseek', name: 'DeepSeek', url: 'https://api.deepseek.com/v1', protocol: 'openai', official: true, icon: deepseekIcon },
  { id: 'qwen', name: 'Qwen', url: 'https://dashscope.aliyuncs.com/compatible-mode/v1', protocol: 'openai', official: true, icon: qwenIcon },
  { id: 'moonshot', name: 'Moonshot', url: 'https://api.moonshot.cn/v1', protocol: 'openai', official: true, icon: moonshotIcon, monochrome: true },
  { id: 'cpa', name: 'CPA', url: 'http://127.0.0.1:8317/v1', protocol: 'openai' },
  { id: 'vertex', name: 'Vertex AI', url: '', protocol: 'vertex', official: true, icon: vertexIcon },
  { id: 'custom', name: 'Custom API', url: '', protocol: 'openai' },
]
export const PROTOCOL_NAMES: Record<ChannelProtocol, string> = { openai: 'OpenAI Chat Completions', responses: 'OpenAI Responses', anthropic: 'Anthropic Messages', vertex: 'Vertex AI' }
export function official(provider: ProviderSettings): boolean {
  const preset = PRESETS.find(item => item.id === provider.extra?.presetId)
  return !!preset?.official && preset.url === (provider.baseURL || '') && preset.protocol === channelProtocol(provider)
}
function VertexSecretField({ label, value, disabled, onChange }: {
  label: string; value: string; disabled: boolean; onChange: (value: string) => void
}) {
  const { t } = useI18n('llm')
  const [visible, setVisible] = useState(false)
  const id = useId()
  const toggleLabel = t(visible ? 'llm:configuration.hideKey' : 'llm:configuration.showKey')
  return <div className={styles.field + ' ' + styles.full} role="group" aria-labelledby={id + '-label'}>
    <div className={styles.fieldHeader}>
      <label id={id + '-label'} htmlFor={id}>{label}</label>
      <SettingsButton variant="ghost" size="icon" type="button" className={styles.iconButton} disabled={disabled}
        aria-label={toggleLabel} title={toggleLabel} aria-controls={id} onClick={() => setVisible(previous => !previous)}>
        {visible ? <EyeOff size={14} /> : <Eye size={14} />}
      </SettingsButton>
    </div>
    <SettingsTextarea id={id} rows={3} disabled={disabled} value={value} className={visible ? undefined : styles.maskedCredential}
      autoComplete="off" autoCapitalize="off" spellCheck={false} onChange={event => onChange(event.target.value)} />
  </div>
}

export function newChannel(agent?: LlmConsumer): ProviderSettings {
  const preset = PRESETS.find(p => p.id === (agent === 'claude' ? 'anthropic' : 'openai'))!
  return { id: crypto.randomUUID(), name: preset.name, authType: authTypeForProtocol(preset.protocol),
    baseURL: preset.url, models: [], extra: { presetId: preset.id, protocol: preset.protocol } }
}

function origin(value?: string) {
  try {
    const url = new URL(value || '')
    return /^https?:$/.test(url.protocol) && !url.username && !url.password && !url.search && !url.hash ? url.origin : ''
  } catch { return '' }
}

function ids(text: string) {
  return [...new Set(text.split(/[,，\r\n]+/).map(m => m.trim()).filter(Boolean))]
}

interface Props {
  initial: ProviderSettings
  creating: boolean
  users: string[]
  activeModels: string[]
  bindings: LlmConsumer[]
  forAgent?: LlmConsumer
  busy: boolean
  setBusy(value: boolean): void
  onCancel(): void
  onSaved(provider: ProviderSettings): Promise<void>
}

export function ChannelEditor({ initial, creating, users, bindings, activeModels, forAgent, busy, setBusy, onCancel, onSaved }: Props) {
  const { t } = useI18n('llm')
  const c = (key: string, values?: Record<string, unknown>) => t('llm:configuration.' + key, values)
  const message = useCheckMessage()
  const [draft, setDraft] = useState(initial)
  const [visible, setVisible] = useState(false)
  const [showPresets, setShowPresets] = useState(creating)
  const [warning, setWarning] = useState('')
  const [error, setError] = useState('')
  const [discard, setDiscard] = useState(false)
  const [pendingPreset, setPendingPreset] = useState('')
  const [manual, setManual] = useState('')
  const [search, setSearch] = useState('')
  const [found, setFound] = useState<string[]>()
  const [fetchError, setFetchError] = useState('')
  const [discovering, setDiscovering] = useState(false)
  const errorNode = useRef<HTMLDivElement>(null)
  const api = useRef<HTMLInputElement>(null)
  const address = useRef<HTMLInputElement>(null)
  const modelInput = useRef<HTMLInputElement>(null)
  const protocol = channelProtocol(draft)
  const isVertex = protocol === 'vertex'
  const models = [...new Set([...(draft.models || []), channelModel(draft)].filter(Boolean))]
  const defaultId = channelModel(draft)
  const edited = (draft !== initial && JSON.stringify(draft) !== JSON.stringify(initial)) || !!manual.trim()
  const disabled = busy || discovering
  const provider: ProviderSettings = { ...draft, name: draft.name.trim(), models,
    defaultModelId: defaultId, modelId: defaultId, baseURL: isVertex ? '' : draft.baseURL?.trim(),
    apiKey: isVertex || draft.authType === 'none' ? undefined : draft.apiKey?.trim(),
    vertexAI: isVertex ? draft.vertexAI : undefined }
  const checks = useModelChecks(provider)
  const invalidEndpoint = !isVertex && !origin(provider.baseURL)
  const missingKey = !isVertex && draft.authType !== 'none' && !provider.apiKey
  const missingVertex = isVertex && (!provider.vertexAI?.projectId?.trim() || !provider.vertexAI?.region?.trim()
    || !(provider.vertexAI.useADC || provider.vertexAI.serviceAccountJSON || provider.vertexAI.serviceAccountPath
      || (provider.vertexAI.clientEmail && provider.vertexAI.privateKey)))
  const connectionError = invalidEndpoint ? c('endpointRequired') : missingKey ? c('keyRequired') : missingVertex ? c('vertexRequired') : ''
  const conflict = bindings.some(agent => !supportsChannel(agent, provider)) || (users.length > 0 && provider.enabled === false)
  const outOfScope = forAgent && !supportsChannel(forAgent, provider)
  const match = (id: string) => id.toLowerCase().includes(search.trim().toLowerCase())
  const included = new Set(models)
  const listed = models.filter(match)
  const candidates = found?.filter(id => !included.has(id) && match(id))
  const testing = models.some(id => checks.get(id)?.state === 'checking')
  const connectionChanged = !!users.length && (provider.apiKey !== initial.apiKey || provider.baseURL !== initial.baseURL
    || channelProtocol(provider) !== channelProtocol(initial) || provider.authType !== initial.authType
    || JSON.stringify(provider.vertexAI) !== JSON.stringify(initial.vertexAI))
  const failed = connectionChanged && activeModels.find(id => checks.get(id)?.state === 'failed')
  const added = ids(manual)
  const disconnected = !models.length && !added.length

  useEffect(() => {
    if (error || discard) errorNode.current?.scrollIntoView({ block: 'nearest' })
  }, [error, discard])
  const update = (patch: Partial<ProviderSettings>, connection = true) => {
    setDraft(prev => ({ ...prev, ...patch }))
    setDiscard(false)
    setPendingPreset('')
    setError('')
    if (connection) { setFound(undefined); setFetchError('') }
  }
  const vertex = (patch: Record<string, unknown>) =>
    update({ vertexAI: { ...draft.vertexAI, ...patch } as ProviderSettings['vertexAI'] })

  const applyPreset = (id: string) => {
    const preset = PRESETS.find(p => p.id === id)!
    const previous = PRESETS.find(p => p.id === draft.extra?.presetId)
    const same = !!origin(draft.baseURL) && origin(preset.url) === origin(draft.baseURL)
    const reset = !same || isVertex
    update({
      name: !draft.name || draft.name === previous?.name ? (id === 'custom' ? '' : preset.name) : draft.name,
      baseURL: preset.url, authType: authTypeForProtocol(preset.protocol),
      extra: { ...draft.extra, presetId: id, protocol: preset.protocol },
      ...(reset ? { models: [], modelId: '', defaultModelId: '', apiKey: undefined, organization: undefined,
        vertexAI: id === 'vertex' ? { projectId: '', region: 'us-central1' } : undefined } : {}),
    })
    if (!creating) setShowPresets(false)
    if (reset) {
      setManual(''); setSearch(''); setVisible(false)
      setWarning(draft.apiKey || draft.vertexAI ? c('keyCleared') : '')
    }
  }
  const choosePreset = (id: string) => {
    const next = PRESETS.find(p => p.id === id)!
    if (draft.extra?.presetId === id && draft.baseURL === next.url && protocol === next.protocol) {
      setPendingPreset('')
      return
    }
    if ((manual.trim() || models.length || draft.vertexAI) && (!origin(next.url) || origin(next.url) !== origin(draft.baseURL))) {
      setPendingPreset(id)
    } else applyPreset(id)
  }
  const changeEndpoint = (baseURL: string) => {
    const reset = !!(draft.apiKey || draft.organization) && (!origin(baseURL) || origin(baseURL) !== origin(draft.baseURL))
    update({ baseURL, ...(reset ? { apiKey: undefined, organization: undefined } : {}) })
    if (reset) { setVisible(false); setWarning(c('keyCleared')) }
  }
  const discover = async () => {
    if (connectionError) {
      setFetchError(connectionError)
      const node = invalidEndpoint ? address.current : api.current
      node?.focus()
      return
    }
    setDiscovering(true); setFetchError(''); setError(''); setFound(undefined)
    try {
      const result = await window.electron.llm.discoverModels(provider)
      setFound([...new Set(result.map(id => id.trim()).filter(id => id && id.length <= 256 && !/[\r\n\0]/.test(id)))])
      setSearch('')
    } catch (err) {
      const code = diagnostic(String(err))
      setFetchError(code === 'failed' ? c('discoveryFailed') : message(code))
    } finally { setDiscovering(false) }
  }
  const setModels = (list: string[], selected = defaultId) => {
    const modelId = list.includes(selected) ? selected : list[0] || ''
    update({ models: list, defaultModelId: modelId, modelId }, false)
  }
  const addManual = () => {
    const list = ids(manual)
    if (!list.length) return
    if (list.some(id => id.length > 256 || id.includes('\0'))) { setError(c('invalidId')); return }
    setModels([...new Set([...models, ...list])])
    setManual(''); setSearch('')
    modelInput.current?.focus()
  }
  const cancel = () => {
    if (!edited) onCancel()
    else { setError(''); setDiscard(true) }
  }
  const save = async () => {
    if (disabled || conflict || testing || failed || pendingPreset || (!edited && !creating)) return
    setError(''); setDiscard(false)
    if (connectionError) {
      setError(connectionError)
      if (!isVertex) (invalidEndpoint ? address : api).current?.focus()
      return
    }
    const all = [...new Set([...models, ...added])]
    if (!provider.name || !all.length) { setError(c('required')); return }
    if (all.some(id => id.length > 256 || id.includes('\0'))) { setError(c('invalidId')); return }
    const modelId = defaultId || all[0]!
    const settings = { ...provider, models: all, modelId, defaultModelId: modelId }
    setBusy(true)
    try {
      const result = await window.electron.llm.saveProvider(settings)
      if (!result.success) throw new Error(result.error || c('saveFailed'))
      await onSaved(settings)
    } catch (err) { setError(err instanceof Error ? err.message : c('saveFailed')) }
    finally { setBusy(false) }
  }
  return <form className={styles.editor} onSubmit={e => { e.preventDefault(); void save() }}>
    <div className={styles.editorTitle}>
      <SettingsButton variant="ghost" size="icon" className={styles.iconButton} disabled={disabled} aria-label={c('back')}
        title={c('back')} onClick={cancel}><ArrowLeft size={17} /></SettingsButton>
      <h4>{c(creating ? 'addChannel' : 'editChannel')}</h4>
      {users.length > 0 && <span>{c('usedBy', { agents: users.join(' · ') })}</span>}
      <label className={styles.inlineCheck}><SettingsCheckbox checked={draft.enabled !== false} disabled={disabled}
        onChange={event => update({ enabled: event.target.checked }, false)} />{c('enabled')}</label>
      {!creating && <SettingsButton variant="ghost" size="small" disabled={disabled} aria-expanded={showPresets}
        onClick={() => { setShowPresets(!showPresets); setPendingPreset('') }}>{c(showPresets ? 'hidePresets' : 'changeService')}</SettingsButton>}
    </div>
    <div className={styles.fields}>
      {showPresets && <div className={styles.field + ' ' + styles.full}>
        <span>{c('preset')}</span>
        <div className={styles.presetGrid} role="group" aria-label={c('preset')}>
          {PRESETS.map(item => <SettingsButton variant="plain" key={item.id} className={styles.presetButton}
            aria-pressed={draft.extra?.presetId === item.id} disabled={disabled}
            title={item.id === 'custom' ? c('custom') : item.name} onClick={() => choosePreset(item.id)}>
            {item.icon ? item.monochrome
              ? <span aria-hidden="true" className={styles.presetIcon + ' ' + styles.monochromeIcon} style={{ maskImage: 'url("' + item.icon + '")' }} />
              : <img className={styles.presetIcon} src={item.icon} alt="" />
              : item.id === 'cpa' ? <Network className={styles.presetIcon} /> : <Plug className={styles.presetIcon} />}
            <span className={styles.presetLabel}>{item.id === 'custom' ? c('custom') : item.name}</span>
          </SettingsButton>)}
        </div>
        {pendingPreset && <div className={styles.deleteConfirm} role="alert">
          <span>{c('switchWarning')}</span>
          <SettingsButton onClick={() => setPendingPreset('')}>{c('cancel')}</SettingsButton>
          <SettingsButton variant="danger" onClick={() => applyPreset(pendingPreset)}>{c('switchPreset')}</SettingsButton>
        </div>}
      </div>}
      <label className={styles.field}><span>{c('name')}</span>
        <SettingsInput aria-label={c('name')} required maxLength={80} value={draft.name} disabled={disabled}
          placeholder={c('namePlaceholder')} onChange={event => update({ name: event.target.value }, false)} />
      </label>
      {!isVertex && <div className={styles.field}><span>{c('protocol')}</span>
        <Select ariaLabel={c('protocol')} disabled={disabled} value={protocol}
          options={Object.entries(PROTOCOL_NAMES).filter(([key]) => key !== 'vertex').map(([value, label]) => ({ value, label }))}
          onChange={value => update({ authType: authTypeForProtocol(value as ChannelProtocol, draft.authType === 'none'),
            extra: { ...draft.extra, protocol: value } })} />
      </div>}
      {!isVertex ? <>
        <label className={styles.field}><span>{c('endpoint')}</span>
          <SettingsInput aria-label={c('endpoint')} ref={address} type="url" required disabled={disabled} value={draft.baseURL || ''}
            placeholder="https://api.example.com/v1" onChange={e => changeEndpoint(e.target.value)} />
        </label>
        <div className={styles.field}><span>{c('apiKey')}</span>
          <InputGroup className={styles.secret}>
            <SettingsInput aria-label={c('apiKey')} ref={api} type={visible ? 'text' : 'password'} autoComplete="new-password"
              disabled={disabled || draft.authType === 'none'} value={draft.authType === 'none' ? '' : draft.apiKey || ''}
              placeholder={draft.authType === 'none' ? '' : 'sk-…'}
              onChange={e => { setWarning(''); update({ apiKey: e.target.value }) }} />
            <SettingsButton variant="ghost" size="icon" className={styles.iconButton} disabled={disabled || draft.authType === 'none'}
              aria-label={c(visible ? 'hideKey' : 'showKey')} onClick={() => setVisible(!visible)}>
              {visible ? <EyeOff size={15} /> : <Eye size={15} />}
            </SettingsButton>
          </InputGroup>
        </div>
        {(protocol === 'openai' || protocol === 'responses') && <label className={styles.inlineCheck}>
          <SettingsCheckbox checked={draft.authType === 'none'} disabled={disabled}
            onChange={e => { setVisible(false); update({ authType: authTypeForProtocol(protocol, e.target.checked) }) }} />
          <span>{c('noAuth')}</span>
        </label>}
      </> : <>
        <label className={styles.field}><span>{c('project')}</span>
          <SettingsInput aria-label={c('project')} disabled={disabled} required value={draft.vertexAI?.projectId || ''} onChange={e => vertex({ projectId: e.target.value })} />
        </label>
        <label className={styles.field}><span>{c('region')}</span>
          <SettingsInput aria-label={c('region')} disabled={disabled} required value={draft.vertexAI?.region || ''} onChange={e => vertex({ region: e.target.value })} />
        </label>
        <label className={styles.inlineCheck}>
          <SettingsCheckbox disabled={disabled} checked={!!draft.vertexAI?.useADC} onChange={e => vertex({ useADC: e.target.checked })} />
          <span>{c('adc')}</span>
        </label>
        {!draft.vertexAI?.useADC && <VertexSecretField label={t('llm:vertex.saJsonLabel')} disabled={disabled}
          value={draft.vertexAI?.serviceAccountJSON || ''} onChange={serviceAccountJSON => vertex({ serviceAccountJSON })} />}
        <details className={styles.full}><summary>{c('advanced')}</summary><div className={styles.fields}>
          {!draft.vertexAI?.useADC && <>
            <label className={styles.field + ' ' + styles.full}><span>{t('llm:vertex.clientEmailLabel')}</span>
              <SettingsInput disabled={disabled} value={draft.vertexAI?.clientEmail || ''} onChange={e => vertex({ clientEmail: e.target.value })} />
            </label>
            <VertexSecretField label={t('llm:vertex.privateKeyLabel')} disabled={disabled}
              value={draft.vertexAI?.privateKey || ''} onChange={privateKey => vertex({ privateKey })} />
            <label className={styles.field + ' ' + styles.full}><span>{c('accountPath')}</span>
              <SettingsInput disabled={disabled} value={draft.vertexAI?.serviceAccountPath || ''} onChange={e => vertex({ serviceAccountPath: e.target.value })} />
            </label>
          </>}
          <label className={styles.field + ' ' + styles.full}><span>{t('llm:vertex.proxyLabel')}</span>
            <SettingsInput disabled={disabled} value={draft.vertexAI?.proxy || ''} onChange={e => vertex({ proxy: e.target.value })} />
          </label>
        </div></details>
      </>}
      {warning && <div role="status" className={styles.warning + ' ' + styles.full}>{warning}</div>}
    </div>
    <section className={styles.models}>
      <div className={styles.fieldHeader}>
        <h4>{c('availableModels')} · {models.length}</h4>
        {!isVertex && <SettingsButton size="small" className={styles.button} disabled={disabled}
          onClick={() => void discover()}><RefreshCw size={14} className={discovering ? styles.spinning : undefined} />
          {c(discovering ? 'modelsLoading' : 'fetchModels')}</SettingsButton>}
      </div>
      <div className={styles.modelAdd}>
        <SettingsInput ref={modelInput} disabled={disabled} aria-label={c('manualModel')} value={manual} placeholder={c('manualHint')}
          onChange={e => { setManual(e.target.value); setError(''); setDiscard(false) }}
          onPaste={e => {
            const list = ids(e.clipboardData.getData('text'))
            if (list.length > 1) { e.preventDefault(); setManual(list.join(', ')) }
          }}
          onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); addManual() } }} />
        <SettingsButton disabled={disabled || !added.some(item => !included.has(item))} className={styles.button} onClick={addManual}>
          <Plus size={14} />{c('addModel')}
        </SettingsButton>
      </div>
      {manual.trim() && added.every(item => included.has(item)) && <p className={styles.hint} role="status">{c('duplicateModel')}</p>}
      {fetchError && <p className={styles.error} role="alert">{fetchError}</p>}
      {found && <p className={styles.hint} role="status">{c(found.length ? 'modelsFound' : 'modelsEmpty', { count: found.length })}</p>}
      {(!!search || models.length + (found?.length || 0) > 5) && <SettingsInput type="search" value={search} aria-label={c('searchModels')}
        placeholder={c('searchModels')} onChange={e => setSearch(e.target.value)} />}
      {candidates && candidates.length > 0 && <div className={styles.candidates}>
        <div className={styles.fieldHeader}><span>{c('discovered', { count: candidates.length })}</span>
          <SettingsButton variant="ghost" size="small" disabled={disabled}
            onClick={() => setModels([...models, ...candidates])}>{c('addListed')}</SettingsButton>
        </div>
        <div className={styles.candidateList}>
          {candidates.map(id => <SettingsButton key={id} variant="plain" disabled={disabled}
            onClick={() => setModels([...models, id])} aria-label={c('addModel') + ' ' + id}>
            <Plus size={14} /><span>{id}</span>
          </SettingsButton>)}
        </div>
      </div>}
      {search && !listed.length && !candidates?.length && <p className={styles.hint}>{c('noModels')}</p>}
      {models.length > 0 && <>
        <p className={styles.hint}>{c('modelHelp')}</p>
        <div className={styles.modelList} role="group" aria-label={c('defaultModel')}>
          {listed.map(id => <div className={styles.modelRow} key={id}>
            <label>
              <input type="radio" name="defaultModel" aria-label={c('defaultModel') + ' ' + id} checked={id === defaultId}
                disabled={disabled} onChange={() => setModels(models, id)} />
              <span>{id}</span>{id === defaultId && <small>{t('llm:provider.defaultBadge')}</small>}
            </label>
            <ProbeRow checks={checks} compact model={id} disabled={disabled || !!connectionError} />
            <SettingsButton variant="ghost" size="icon" className={styles.iconButton} aria-label={c('removeModel') + ' ' + id}
              title={c('removeModel')} disabled={disabled || checks.get(id)?.state === 'checking'}
              onClick={() => setModels(models.filter(m => m !== id))}><X size={15} /></SettingsButton>
          </div>)}
        </div>
        {connectionError && <p className={styles.warning}>{connectionError}</p>}
      </>}
    </section>
    {conflict && <div className={styles.error} role="alert">{c('conflict', { agents: users.join(' · ') })}</div>}
    {outOfScope && <div className={styles.warning}>{c('incompatible')}</div>}
    {failed && <div className={styles.error} role="alert">{c('failedActive', { model: failed })}</div>}
    {connectionChanged && <p className={styles.hint}>{c('sharedChange', { agents: users.join(' · ') })}</p>}
    <div ref={errorNode} className={styles.editorFeedback}>
      {error && <div role="alert" className={styles.error}>{error}</div>}
      {discard && <div className={styles.deleteConfirm} role="alert">
        <span>{c('discardPrompt')}</span>
        <SettingsButton onClick={() => setDiscard(false)}>{c('continueEditing')}</SettingsButton>
        <SettingsButton variant="danger" onClick={onCancel}>{c('discard')}</SettingsButton>
      </div>}
    </div>
    <SettingsFooter className={styles.footer}>
      <span>{disconnected ? c('needModel') : manual.trim() && c('includeManual')}</span>
      <div className={styles.rowActions}>
        <SettingsButton disabled={disabled} onClick={cancel}>{c('cancel')}</SettingsButton>
        <SettingsButton variant="primary" type="submit"
          disabled={disabled || testing || disconnected || !!failed || conflict || !!pendingPreset || (!creating && !edited)}>
          {busy ? c('working') : c(forAgent && !outOfScope ? 'saveReturn' : 'save')}
        </SettingsButton>
      </div>
    </SettingsFooter>
  </form>
}
