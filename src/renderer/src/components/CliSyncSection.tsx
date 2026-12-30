// weave:terminal-cli-providers
import { Button, Input, SettingsCheckbox, SettingsFooter } from '@janusx/ui'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, ChevronRight, FileText, LogIn, Plus, RefreshCw, Trash2 } from 'lucide-react'
import type { ProviderSettings } from '@janusx/llm-core'
import { useI18n } from '@/i18n/useI18n'
import { EXTERNAL_CLI_TOOL_META } from '../../../shared/ipc/external-cli'
import { LLM_CONSUMERS, channelModel, channelModels, channelProtocol, supportsChannel, type AgentModelBinding, type LlmConfiguration, type LlmConsumer } from '../../../shared/llm-configuration'
import { NATIVE_LOGIN_CAPABILITIES, type NativeLoginState } from '../../../shared/native-login'
import { TerminalPresetIcon } from './ui/TerminalPresetIcon'
import { Select } from './ui/Select'
import { superAgentSelection } from '../../../shared/superagent-engine'
import { ChannelEditor, newChannel, official, PROTOCOL_NAMES } from './ChannelEditor'
import { ChannelModelField } from './ChannelModelField'
import { ModelVerification, useModelChecks } from './ModelVerification'
import styles from './LlmConfiguration.module.css'

const nameOf = (consumer: LlmConsumer) => EXTERNAL_CLI_TOOL_META[consumer].displayName
const files = { claude: 'settings.json', codex: 'config.toml', pi: 'models.json + settings.json', opencode: 'opencode.json / .jsonc' }
function changed(saved: AgentModelBinding, draft?: AgentModelBinding) {
  return !!draft && (saved.mode !== draft.mode || saved.providerId !== draft.providerId || saved.modelId !== draft.modelId?.trim())
}

function notify(providerId?: string, preferDefault = false) {
  window.dispatchEvent(new CustomEvent('janus:llm-config-changed', { detail: { updatedProviderId: providerId, preferDefault } }))
}

export function CliSyncSection() {
  const { t } = useI18n('llm')
  const c = (key: string, values?: Record<string, unknown>) => t('llm:configuration.' + key, values)
  const [config, setConfig] = useState<LlmConfiguration | null>(null)
  const [view, setView] = useState<'agents' | 'channels'>('agents')
  const [active, setActive] = useState<LlmConsumer>('janus')
  const [drafts, setDrafts] = useState<Partial<Record<LlmConsumer, AgentModelBinding>>>({})
  const [editing, setEditing] = useState<{ provider: ProviderSettings; forAgent?: LlmConsumer } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [overwrite, setOverwrite] = useState(false)
  const [savedId, setSavedId] = useState('')
  const heading = useRef<HTMLDivElement>(null)
  const current = drafts[active] || config?.bindings[active]
  const provider = current?.providerId ? config?.providers[current.providerId] : undefined
  const modelChecks = useModelChecks(provider)
  const request = useRef<symbol>()
  const [query, setQuery] = useState('')
  const [deleting, setDeleting] = useState<string | null>(null)
  const [loginState, setLoginState] = useState<NativeLoginState | null>(null)
  const [loginChecking, setLoginChecking] = useState(false)
  const [loginFailure, setLoginFailure] = useState('')
  const loginPollDeadline = useRef(0)
  const loginFailureTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const shownLaunchError = useRef('')
  const showLoginFailure = useCallback((message: string) => {
    setLoginFailure(message)
    if (loginFailureTimer.current) clearTimeout(loginFailureTimer.current)
    // Transient by design: a launch failure is a one-shot diagnosis, not
    // panel state — it must not park itself at the top of the settings page.
    loginFailureTimer.current = setTimeout(() => setLoginFailure(''), 15_000)
  }, [])
  useEffect(() => () => { if (loginFailureTimer.current) clearTimeout(loginFailureTimer.current) }, [])
  const load = useCallback(async () => { setConfig(await window.electron.llm.getConfiguration()) }, [])
  useEffect(() => { void load().catch(err => setError(String(err))) }, [load])
  const act = async (operation: () => Promise<void>) => {
    setBusy(true); setError(''); setNotice('')
    try { await operation() } catch (err) { setError(err instanceof Error ? err.message : String(err)) } finally { setBusy(false) }
  }
  // Native "login first": poll the Agent's credential file while a native
  // binding is selected. The credentials file is the only success signal —
  // ownership of the actual sign-in stays with each CLI (usually browser OAuth).
  const nativeActive = view === 'agents' && active !== 'janus' && current?.mode === 'native'
  const loginCapability = active === 'janus' ? undefined : NATIVE_LOGIN_CAPABILITIES[active].login
  const checkLogin = useCallback(async () => {
    const ticket = Symbol()
    request.current = ticket
    setLoginChecking(true)
    try {
      const state = await window.electron.llm.getNativeLoginStatus(active)
      if (ticket !== request.current) return state
      setLoginState(state)
      // A background login that died early (port bind, browser closed, …)
      // surfaces once under the status row; the main process forgets it after
      // one read, and the message auto-dismisses.
      if (state.launchError && state.launchError !== shownLaunchError.current) {
        shownLaunchError.current = state.launchError
        showLoginFailure(state.launchError)
      }
      if (state.status === 'logged-in') {
        setLoginFailure('')
        shownLaunchError.current = ''
        setNotice(previous => previous === t('llm:configuration.nativeLoginOpened') ? '' : previous)
      }
      return state
    } catch {
      if (ticket === request.current) setLoginState({ status: 'unknown', checkedAt: '' })
      return { status: 'unknown' as const, checkedAt: '' }
    } finally { if (ticket === request.current) setLoginChecking(false) }
  }, [active, showLoginFailure, t])
  useEffect(() => {
    setLoginState(null)
    setLoginFailure('')
    setLoginChecking(false)
    shownLaunchError.current = ''
    if (!nativeActive) return
    let disposed = false
    loginPollDeadline.current = Date.now() + 5 * 60_000
    const poll = async () => {
      if (disposed) return
      const state = await checkLogin()
      if (disposed || !loginCapability || state.status === 'logged-in') return
      if (Date.now() > loginPollDeadline.current) return
      timer = setTimeout(() => { void poll() }, 2500)
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    void poll()
    const onFocus = () => { void checkLogin() }
    window.addEventListener('focus', onFocus)
    return () => {
      request.current = undefined
      disposed = true
      if (timer) clearTimeout(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [nativeActive, checkLogin, loginCapability])
  const startNativeLogin = async () => {
    if (!loginCapability) return
    shownLaunchError.current = ''
    setLoginFailure('')
    await act(async () => {
      // The CLI runs in a hidden main-process PTY and opens the browser
      // itself; the settings page stays put and the poll flips state.
      loginPollDeadline.current = Date.now() + 5 * 60_000
      const result = await window.electron.llm.startNativeLogin(active)
      if (!result.success) throw new Error(result.error || c('nativeLoginFailed'))
      setNotice(c('nativeLoginOpened'))
    })
  }
  if (!config) return <section className={styles.root} aria-busy={!error}>
    {error ? <><p role="alert">{error}</p><Button className={styles.button} onClick={() => void act(load)}>{c('retry')}</Button></> : <p>{c('loading')}</p>}
  </section>
  const providers = Object.values(config.providers)
  const matchingProviders = providers.filter(item =>
    [item.name, ...channelModels(item)].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  const saved = config.bindings[active]
  const selected = drafts[active] || saved
  const model = selected.modelId ?? (provider && channelModel(provider)) ?? ''
  const draftChanged = changed(saved, selected)
  const pending = !!saved.needsApply
  const needsWrite = draftChanged || pending
  const native = selected.mode === 'native'
  const status = modelChecks.get(model)
  const fileChanged = saved.fileChanged
  const canApply = needsWrite && (!fileChanged || (overwrite && !native)) && !busy && (native
    ? !!loginState && !loginChecking && loginState.status !== 'logged-out'
    : selected.mode === 'unconfigured' || (provider && supportsChannel(active, provider) && !!model.trim()
      && model.trim().length <= 256 && modelChecks.ready && status?.state !== 'checking' && status?.state !== 'failed'))
  const coordinator = superAgentSelection(config.bindings.superagent)
  const bound = (id: string) => LLM_CONSUMERS.filter(idOfAgent => config.bindings[idOfAgent].providerId === id)
  const usersOf = (id: string) => [...bound(id).map(nameOf), ...(coordinator?.providerId === id ? ['SuperAgent'] : [])]
  const summary = (binding: AgentModelBinding) => {
    const channel = binding.providerId && config.providers[binding.providerId]
    return channel ? (binding.modelId || channelModel(channel)) + ' · ' + channel.name
      : c(binding.mode === 'native' ? 'native' : 'notConfigured')
  }
  const clear = () => { setNotice(''); setError('') }
  const focusHeading = () => requestAnimationFrame(() => heading.current?.scrollIntoView({ block: 'nearest' }))
  const selectAgent = (id: LlmConsumer) => {
    clear()
    setOverwrite(false)
    if (active !== id) setLoginState(null)
    setActive(id)
    setView('agents')
    focusHeading()
  }
  const changeBinding = (binding?: AgentModelBinding) => {
    clear()
    setOverwrite(false)
    setDrafts(previous => ({ ...previous, [active]: binding }))
  }
  const fromChannel = (channel: ProviderSettings): AgentModelBinding => ({
    mode: 'provider', providerId: channel.id, modelId: channelModel(channel),
  })
  const selectSource = (id: string) => {
    const channel = config.providers[id]
    if (id === selected.providerId) return
    changeBinding(channel ? (saved.providerId === id ? undefined : fromChannel(channel))
      : { mode: active === 'janus' ? 'unconfigured' : 'native' })
  }
  const edit = (channel?: ProviderSettings, forAgent?: LlmConsumer) => {
    clear()
    setDeleting(null)
    if (!editing) setEditing({ provider: channel || newChannel(forAgent), forAgent })
    setView('channels')
    focusHeading()
  }
  const apply = () => act(async () => {
    if (!canApply) return
    const result = await window.electron.llm.applyBinding(active, selected.mode === 'provider'
      ? { mode: 'provider', providerId: selected.providerId, modelId: model.trim(),
        ...(fileChanged && overwrite ? { confirmOverwrite: true } : {}) } : { mode: selected.mode })
    if (!result.success) {
      if (result.error === 'EXTERNAL_CONNECTION_CHANGED' || result.error?.includes('changed outside JanusX')) {
        setOverwrite(false)
        setConfig({ ...config, bindings: { ...config.bindings, [active]: { ...saved, fileChanged: true, needsApply: true } } })
        throw new Error(c('reviewExternal'))
      }
      throw new Error(result.error || c('applyFailed'))
    }
    await load()
    changeBinding()
    notify(selected.providerId, active === 'janus')
    setNotice(c(active !== 'janus' ? 'applied' : selected.mode === 'unconfigured' ? 'cleared' : 'appliedInternal'))
  })
  const onSaved = async (channel: ProviderSettings) => {
    await load()
    notify(channel.id)
    setEditing(null)
    setQuery('')
    setSavedId(channel.id)
    if (editing?.forAgent && supportsChannel(editing.forAgent, channel)) {
      const id = editing.forAgent
      selectAgent(id)
      setDrafts(prev => ({ ...prev, [id]: fromChannel(channel) }))
      setNotice(c('savedFor', { agent: nameOf(id) }))
    } else {
      setNotice(c('saved', { name: channel.name }))
      focusHeading()
    }
  }
  const remove = (id: string) => act(async () => {
    const result = await window.electron.llm.removeTerminalProvider('janus', id)
    if (!result.success) throw new Error(result.error || c('deleteFailed'))
    await load()
    setDrafts(prev => Object.fromEntries(Object.entries(prev).filter(([, binding]) => binding?.providerId !== id)))
    setDeleting(null)
    notify(id)
  })
  const feedback = error ? <div className={styles.error} role="alert">{error}</div> :
    notice ? <div className={styles.notice} role="status"><Check size={15} />{notice}</div> : null
  const savedUsers = bound(savedId).filter(agent => config.bindings[agent].needsApply)
  const blockedReason = (item: ProviderSettings) => item.enabled === false ? c('disabled')
    : c('needsProtocol', { protocol: active === 'codex' ? 'Responses' : active === 'claude' ? 'Anthropic Messages' : c('nonVertex') })
  const stateLabel = (agent: LlmConsumer) => changed(config.bindings[agent], drafts[agent])
    ? c('dirty') : config.bindings[agent].needsApply ? c('pending') : ''
  return <section className={styles.root}>
    <div className={styles.navigation} ref={heading} role="tablist" aria-label={c('title')}>
      {(['agents', 'channels'] as const).map(tab =>
        <Button variant="plain" key={tab} role="tab" aria-selected={view === tab} disabled={busy}
          onClick={() => { setView(tab); clear(); setDeleting(null) }}>
          {c(tab)}{tab === 'channels' && view !== tab && editing && <span className={styles.pending}>{c('editing')}</span>}
        </Button>)}
    </div>
    <div role="tabpanel" hidden={view !== 'agents'} className={styles.agentPage} aria-label={c('agents')}>
      <div className={styles.agentList}>
        {LLM_CONSUMERS.map(id => <Button variant="plain" key={id} disabled={busy} className={styles.agentRow}
          aria-pressed={id === active} onClick={() => selectAgent(id)}>
          <TerminalPresetIcon preset={id} />
          <span className={styles.agentName}>{nameOf(id)}</span>
          <span className={styles.summary} title={summary(config.bindings[id])}>{summary(config.bindings[id])}</span>
          {stateLabel(id) && <span title={stateLabel(id)} className={styles.pending}>
            <span className={styles.statusText}>{stateLabel(id)}</span>
          </span>}
        </Button>)}
      </div>
      <div className={styles.mobileAgent}>
        <Select ariaLabel={c('chooseAgent')} displayLabel={nameOf(active)} value={active} disabled={busy} onChange={id => selectAgent(id as LlmConsumer)}
          options={LLM_CONSUMERS.map(id => ({ value: id, icon: <TerminalPresetIcon preset={id} style={{ width: 17, height: 17 }} />,
            label: [nameOf(id), stateLabel(id)].filter(Boolean).join(' · ') }))} />
      </div>
      <div className={styles.bindingPanel} key={active}>
        <div className={styles.panelHeading}>
          <h4>{nameOf(active)}</h4>
          {stateLabel(active) && <span className={styles.pending}>{stateLabel(active)}</span>}
        </div>
        <div className={styles.current}>{saved.mode === 'unconfigured' && !draftChanged
          ? c('firstHint') : <>{c(fileChanged ? 'lastApplied' : 'current')}<strong>{summary(saved)}</strong></>}</div>
        <div className={styles.bindingFields}>
          {(active !== 'janus' || providers.length > 0) && <div className={styles.field}>
            <div className={styles.fieldHeader}><span>{c('source')}</span>
              {provider && <span>{PROTOCOL_NAMES[channelProtocol(provider)]}</span>}
            </div>
            <Select displayLabel={selected.mode === 'unconfigured' && !draftChanged ? c('chooseChannel') : undefined}
              ariaLabel={c('source')} value={selected.mode === 'provider' ? selected.providerId || '' : selected.mode}
              showValueTitle disabled={busy} onChange={selectSource}
              options={[
                { value: active === 'janus' ? 'unconfigured' : 'native', label: c(active === 'janus' ? 'notConfigured' : 'native') },
                ...providers.map(item => ({ value: item.id, disabled: !supportsChannel(active, item),
                  label: item.name + (supportsChannel(active, item) ? '' : ' · ' + blockedReason(item)) })),
              ]} />
          </div>}
          {provider && selected.mode === 'provider' && <>
            <ChannelModelField provider={provider} value={model} disabled={busy}
              onChange={modelId => changeBinding({ ...selected, modelId })} />
            {!supportsChannel(active, provider)
              ? <div role="alert" className={styles.error}>{blockedReason(provider)}</div>
              : <ModelVerification key={provider.id} checks={modelChecks} model={model} disabled={busy} />}
          </>}
          {native && <div>
            <div className={styles.loginStatus}>
              <span className={styles.badge} data-state={loginState?.status || 'checking'}>
                {!loginState ? c('nativeLoginChecking') : loginState.status === 'logged-in' ? c('credentialsFound')
                  : loginState.status === 'logged-out' ? c('nativeLoggedOut') : c('nativeLoginUnknown')}
              </span>
              {loginCapability && loginState?.status === 'logged-out' &&
                <Button size="small" className={styles.button} disabled={busy} onClick={() => void startNativeLogin()}>
                  <LogIn size={14} />{c('nativeLogin')}
                </Button>}
              {loginCapability && <Button variant="ghost" size="icon" className={styles.iconButton} aria-label={c('nativeLoginRefresh')}
                title={c('nativeLoginRefresh')} disabled={loginChecking} onClick={() => void checkLogin()}>
                <RefreshCw size={14} className={loginChecking ? styles.spinning : undefined} />
              </Button>}
            </div>
            {loginFailure && <p className={styles.loginFailure} role="alert">{loginFailure}</p>}
            <p className={styles.hint}>{loginState?.status === 'logged-out' ? c('nativeLoginHint')
              : c(draftChanged ? 'nativeRestore' : 'nativeManaged', { agent: nameOf(active) })}</p>
          </div>}
          {(!providers.some(channel => supportsChannel(active, channel)) || selected.mode === 'unconfigured') &&
            <div className={styles.setup}>
              <Button variant={!providers.length && active === 'janus' ? 'primary' : 'ghost'} className={styles.link}
                disabled={busy} onClick={() => edit(undefined, active)}>
                <Plus size={15} />{c(editing ? 'resumeEditor' : !providers.length ? 'addFirst' : 'addChannel')}
              </Button>
            </div>}
          {fileChanged && (native ? <p className={styles.warning} role="alert">{c('fileConflict')}</p>
            : <label className={styles.inlineCheck}>
              <SettingsCheckbox checked={overwrite} disabled={busy} onChange={e => setOverwrite(e.target.checked)} />
              {c('confirmOverwrite')}
            </label>)}
          {active !== 'janus' && (provider || draftChanged) &&
            <details className={styles.writePreview}>
              <summary><FileText size={15} />{c('writeFile', { file: files[active] })}<ChevronRight size={14} /></summary>
              <p>{native ? c('nativeRestore') : c('writeFields', { model, channel: provider?.name })}</p>
              <p>{c('writeOverrides')}</p>
            </details>}
          {active === 'janus' && draftChanged && <p className={styles.hint}>{c(selected.mode === 'unconfigured' ? 'clearWarning' : 'internalHint')}</p>}
        </div>
        {feedback}
        {(needsWrite || selected.mode === 'provider') && <SettingsFooter sticky={false} className={styles.footer}>
          <span>{!needsWrite ? c('noChanges') : status?.state === 'failed' ? c('verifyFailed') : ''}</span>
          <div className={styles.rowActions}>
            {draftChanged && <Button disabled={busy} variant="ghost" onClick={() => changeBinding()}>{c('reset')}</Button>}
            <Button variant="primary" className={styles.primary} disabled={!canApply} onClick={() => void apply()}>
              {busy ? c('working') : c(selected.mode === 'unconfigured' ? 'clearDefault' : 'applyTo', { agent: nameOf(active) })}
            </Button>
          </div>
        </SettingsFooter>}
      </div>
    </div>
    <div role="tabpanel" hidden={view !== 'channels'} aria-label={c('channels')}>
      {editing ? <ChannelEditor key={editing.provider.id} initial={editing.provider} creating={!config.providers[editing.provider.id]}
        users={usersOf(editing.provider.id)} forAgent={editing.forAgent} bindings={bound(editing.provider.id)}
        activeModels={[...bound(editing.provider.id).map(id => config.bindings[id].modelId || channelModel(editing.provider)),
          ...(coordinator?.providerId === editing.provider.id ? [coordinator.modelId] : [])]}
        busy={busy} setBusy={setBusy} onSaved={onSaved}
        onCancel={() => { setEditing(null); clear(); if (editing.forAgent) selectAgent(editing.forAgent); focusHeading() }} />
        : <>
          {feedback}
          {notice && savedUsers.length > 0 && <div className={styles.reapply}>
            {c('pending')}{savedUsers.map(id => <Button key={id} size="small" onClick={() => selectAgent(id)}>{nameOf(id)}<ChevronRight size={14} /></Button>)}
          </div>}
          <div className={styles.toolbar}>
            <Input aria-label={c('search')} placeholder={c('search')} type="search" value={query} onChange={event => setQuery(event.target.value)} />
            <Button variant="primary" className={styles.primary} disabled={busy} onClick={() => edit()}><Plus size={14} />{c('addChannel')}</Button>
          </div>
          <div className={styles.channelList}>
            {!matchingProviders.length && <div className={styles.empty} role="status">
              <h4>{c(providers.length ? 'noMatchingChannels' : 'emptyTitle')}</h4>
              <p>{c(providers.length ? 'channelSearchHint' : 'emptyDescription')}</p>
            </div>}
            {matchingProviders.map(item => {
              const users = usersOf(item.id)
              return <div key={item.id} className={styles.channelRow}>
                <div className={styles.channelInfo}>
                  <div className={styles.channelTitle}><strong>{item.name}</strong>
                    {official(item) && <span className={styles.badge}>{c('official')}</span>}
                    {item.enabled === false && <span className={styles.pending}>{c('disabled')}</span>}
                  </div>
                  <span>{PROTOCOL_NAMES[channelProtocol(item)]} · {c('modelCount', { count: channelModels(item).length })} · {channelModel(item)}</span>
                  <small title={item.baseURL}>{item.baseURL || item.vertexAI?.projectId}</small>
                  {users.length > 0 && <small>{c('usedBy', { agents: users.join(' · ') })}</small>}
                </div>
                <div className={styles.rowActions}>
                  <Button disabled={busy} onClick={() => edit(item)}>{c('edit')}</Button>
                  <Button variant="ghost" size="icon" className={styles.iconButton} aria-label={c('deleteChannel', { name: item.name })}
                    disabled={busy || users.length > 0} title={users.length ? c('inUseHint') : c('delete')} onClick={() => setDeleting(item.id)}><Trash2 size={15} /></Button>
                </div>
                {deleting === item.id && <div className={styles.deleteConfirm}>
                  <span>{c('confirmDelete', { name: item.name })}</span>
                  <Button disabled={busy} onClick={() => setDeleting(null)}>{c('cancel')}</Button>
                  <Button variant="danger" disabled={busy} onClick={() => void remove(item.id)}>{c('delete')}</Button>
                </div>}
              </div>
            })}
          </div>
        </>}
    </div>
  </section>
}
