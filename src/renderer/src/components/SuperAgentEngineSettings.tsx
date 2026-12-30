// weave:agent-superagent-engines
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, SettingsFooter } from '@janusx/ui'
import { ChevronRight, LogIn, RefreshCw } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { channelModel, type LlmConfiguration } from '../../../shared/llm-configuration'
import {
  CODEX_DEFAULT,
  CODEX_ENGINE,
  codexDefaultEffort,
  codexEfforts,
  codexSelection,
  isCodexEffort,
  superAgentSelection,
  type CodexStatus,
  type CodexUsageWindow,
  type SuperAgentSelection,
} from '../../../shared/superagent-engine'
import { Select } from './ui/Select'
import { ChannelModelField } from './ChannelModelField'
import { ModelVerification, useModelChecks } from './ModelVerification'
import type { HistoryPage } from '../../../shared/ipc/janus-chat'
import records from './janus/TranscriptWindow.module.css'
import styles from './LlmConfiguration.module.css'

export function SuperAgentEngineSettings() {
  const { t } = useI18n('llm')
  const [config, setConfig] = useState<LlmConfiguration>()
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    setError('')
    try {
      setConfig(await window.electron.llm.getConfiguration())
    } catch (err) {
      setError(String(err))
    }
  }, [])
  useEffect(() => { void load() }, [load])
  return (
    <section className={styles.root} data-jx-settings-layout="form" aria-busy={!config && !error}>
      {config ? <EngineForm config={config} /> : error ? (
        <>
          <p className={styles.error} role="alert">{error}</p>
          <Button onClick={() => void load()}>{t('llm:configuration.retry')}</Button>
        </>
      ) : <p>{t('llm:configuration.loading')}</p>}
    </section>
  )
}

function EngineForm({ config }: { config: LlmConfiguration }) {
  const { t } = useI18n('llm')
  const c = (key: string, values?: Record<string, unknown>) => t('llm:configuration.' + key, values)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [applied, setApplied] = useState(false)
  const clearFeedback = () => {
    setError('')
    setApplied(false)
  }
  const act = async (operation: () => Promise<void>) => {
    clearFeedback()
    setBusy(true)
    try {
      await operation()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }
  const saved = config.bindings.superagent
  const [draft, setDraft] = useState<SuperAgentSelection | null | undefined>(() =>
    saved ? superAgentSelection(saved) : null,
  )
  const [status, setStatus] = useState<CodexStatus>()
  const [checking, setChecking] = useState(false)
  const [loginUntil, setLoginUntil] = useState(0)
  const probe = useRef<symbol>()
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const node = panel.current
    if (!node) return
    // In the single-column layout, login and usage can expand after mount.
    // Only move a growing panel when it can fit, never follow manual scrolling.
    let height = 0
    const observer = new ResizeObserver(() => {
      const box = node.getBoundingClientRect()
      if (box.height > height && box.bottom > window.innerHeight && box.height < window.innerHeight - 120)
        node.scrollIntoView({ block: 'nearest' })
      height = box.height
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  const native = draft?.providerId === CODEX_ENGINE
  const catalog = status?.state === 'ready' ? status : undefined
  const provider = draft && !native ? config.providers[draft.providerId] : undefined
  const checks = useModelChecks(provider)
  const apiState = draft && provider ? checks.get(draft.modelId)?.state : undefined
  const missingProvider = !!draft && !native && (!provider || provider.enabled === false)
  const missingModel = native && !!catalog && draft.modelId !== CODEX_DEFAULT && !catalog.models.includes(draft.modelId)
  const levels = native ? codexEfforts(catalog, draft.modelId) : []
  const cliEffort = native ? codexDefaultEffort(catalog, draft.modelId) : undefined
  const missingEffort = native && !!catalog && !!draft.reasoningEffort && !levels.includes(draft.reasoningEffort)
  const effortLabel = (value: string) => t('terminal:conversation.efforts.' + value)
  const janus = config.bindings.janus
  const inherited = janus.providerId && config.providers[janus.providerId]
  const check = useCallback(async (refresh: boolean) => {
    const id = Symbol()
    probe.current = id
    setChecking(true)
    try {
      const next = await window.electron.llm.getCodexStatus(refresh)
      if (probe.current !== id) return
      setStatus(next)
      if (next.state === 'ready') setLoginUntil(0)
    } catch {
      if (probe.current === id) setStatus({ state: 'unavailable' })
    } finally {
      if (probe.current === id) setChecking(false)
    }
  }, [])

  useEffect(() => {
    if (!native) return
    void check(false)
    return () => {
      probe.current = undefined
    }
  }, [native, check])

  // Poll only after an explicit login attempt. A credential file alone cannot confirm ChatGPT auth.
  useEffect(() => {
    if (!native || !loginUntil || busy || checking) return
    if (Date.now() >= loginUntil) {
      setLoginUntil(0)
      return
    }
    const refresh = () => void check(true)
    const timer = setTimeout(refresh, 5000)
    window.addEventListener('focus', refresh)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [check, native, busy, checking, loginUntil])

  const change = (selection: SuperAgentSelection | null) => {
    clearFeedback()
    if (selection?.providerId !== CODEX_ENGINE) {
      setStatus(undefined)
      setChecking(false)
      setLoginUntil(0)
    }
    setDraft(selection)
  }
  const login = () =>
    act(async () => {
      const result = await window.electron.llm.startNativeLogin('codex')
      if (!result.success) throw new Error(result.error || c('nativeLoginFailed'))
      setLoginUntil(Date.now() + 5 * 60_000)
    })
  const apply = () =>
    act(async () => {
      if (draft === undefined) return
      const result = await window.electron.llm.applySuperAgentDefault(draft)
      if (!result.success) {
        if (result.status) setStatus(result.status)
        throw new Error(result.error || c('engineUnchanged'))
      }
      window.dispatchEvent(new CustomEvent('janus:llm-config-changed', { detail: { superAgent: true } }))
      setApplied(true)
    })
  const blocked =
    draft === undefined ||
    missingProvider || apiState === 'failed' || apiState === 'checking' ||
    (draft !== null && !superAgentSelection(draft)) ||
    (native && (checking || !catalog || missingModel || missingEffort))
  const account = catalog?.plan ? 'ChatGPT ' + catalog.plan[0]!.toUpperCase() + catalog.plan.slice(1) : 'ChatGPT'
  const state = status?.state || 'unavailable'
  const defaultOption = c('cliDefault') + (catalog?.defaultModel ? ' · ' + catalog.defaultModel : '')
  return (
    <div className={`${styles.bindingPanel} ${styles.superAgentPanel}`} ref={panel}>
      <div className={`${styles.fields} ${native && catalog ? styles.codexFields : ''}`}>
        <label className={styles.field}>
          <span>{c('mainEngine')}</span>
          <Select
            ariaLabel={c('mainEngine')}
            disabled={busy}
            value={draft === null ? 'follow' : native ? 'codex' : draft ? 'api/' + draft.providerId : 'invalid'}
            options={[
              { value: 'follow', label: c('followJanus') },
              { value: 'codex', label: CODEX_DEFAULT },
              ...(draft === undefined || (missingProvider && !provider)
                ? [
                    {
                      value: draft ? 'api/' + draft.providerId : 'invalid',
                      label: c('engineUnavailable'),
                      disabled: true,
                    },
                  ]
                : []),
              ...Object.values(config.providers)
                .filter((p) => p.id !== CODEX_ENGINE)
                .map((p) => ({
                  value: 'api/' + p.id,
                  label: p.name + ' · API',
                  disabled: p.enabled === false,
                })),
            ]}
            onChange={(value) => {
              if (value === 'follow') return change(null)
              if (value === 'codex') return change({ providerId: CODEX_ENGINE, modelId: CODEX_DEFAULT })
              const channel = config.providers[value.slice(4)]
              if (channel) change({ providerId: channel.id, modelId: channelModel(channel) })
            }}
          />
        </label>
        {native && (
          <label className={styles.field}>
            <span>{c('model')}</span>
            <Select
              ariaLabel={c('model')}
              disabled={busy || checking || !catalog}
              value={draft.modelId}
              options={[
                { value: CODEX_DEFAULT, label: defaultOption },
                ...(!catalog?.models.includes(draft.modelId) && draft.modelId !== CODEX_DEFAULT
                  ? [{ value: draft.modelId, label: draft.modelId, disabled: true }]
                  : []),
                ...(catalog?.models || []).map((value) => ({ value, label: value })),
              ]}
              onChange={(modelId) => change(codexSelection(catalog, modelId, draft.reasoningEffort))}
            />
          </label>
        )}
        {native && catalog && (
          <label className={styles.field}>
            <span>{t('terminal:conversation.picker.effort')}</span>
            <Select
              ariaLabel={t('terminal:conversation.picker.effort')}
              disabled={busy || checking || (!levels.length && !missingEffort)}
              value={draft.reasoningEffort ?? 'cli'}
              options={[
                { value: 'cli', label: c('followCli') + (cliEffort ? ' · ' + effortLabel(cliEffort) : '') },
                ...(missingEffort && draft.reasoningEffort
                  ? [{ value: draft.reasoningEffort, label: effortLabel(draft.reasoningEffort), disabled: true }]
                  : []),
                ...levels.map(value => ({ value, label: effortLabel(value) })),
              ]}
              onChange={value => change(codexSelection(catalog, draft.modelId, isCodexEffort(value) ? value : undefined))}
            />
          </label>
        )}
        {draft && provider && (
          <ChannelModelField provider={provider} value={draft.modelId} disabled={busy}
            onChange={modelId => change({ ...draft, modelId })} />
        )}
      </div>
      {draft && provider && <ModelVerification key={provider.id} checks={checks} model={draft.modelId} disabled={busy} />}
      {native && (
        <>
          <div className={styles.loginStatus} role="status" aria-busy={checking}>
            <span className={styles.badge} data-state={checking ? 'checking' : catalog ? 'logged-in' : 'logged-out'}>
              {checking || !status
                ? c('nativeLoginChecking')
                : catalog
                  ? account + ' · ' + c('nativeLoggedIn')
                  : c('codexStatus.' + state)}
            </span>
            {state === 'login-required' && (
              <Button type="button" className={styles.button} onClick={() => void login()} disabled={busy || checking}>
                <LogIn size={13} />
                {c('nativeLogin')}
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={styles.iconButton}
              disabled={busy || checking}
              aria-label={c('nativeLoginRefresh')}
              title={c('nativeLoginRefresh')}
              onClick={() => {
                clearFeedback()
                void check(true)
              }}
            >
              <RefreshCw size={13} className={checking ? styles.spinning : undefined} />
            </Button>
          </div>
          {catalog && !checking && <CodexUsage />}
          {!missingEffort && ['ultra', 'persistent'].includes(draft.reasoningEffort ?? cliEffort ?? '') &&
            <p className={styles.hint}>{c('nativeEffortMode')}</p>}
          {missingEffort && <p role="alert" className={styles.loginFailure}>{c('effortUnavailable')}</p>}
          {loginUntil > 0 && <p className={styles.hint}>{c('nativeLoginOpened')}</p>}
          {missingModel && (
            <p role="alert" className={styles.loginFailure}>
              {c('modelUnavailable')}
            </p>
          )}
          <p className={styles.hint}>{c('codexHint')}</p>
        </>
      )}
      {(missingProvider || draft === undefined) && (
        <p role="alert" className={styles.loginFailure}>
          {c('engineUnavailable')}
        </p>
      )}
      {draft === null && (
        <p className={styles.hint}>
          {inherited && inherited.enabled !== false
            ? c('inheritedModel', { name: inherited.name, model: janus.modelId || channelModel(inherited) })
            : c('noJanusDefault')}
        </p>
      )}
      {(missingProvider || draft === undefined || (draft === null && (!inherited || inherited.enabled === false))) && <p className={styles.footnote}>{c('engineScope')}</p>}
      {error && <div className={styles.error} role="alert">{error}</div>}
      <SettingsFooter sticky={false} className={styles.footer}>
        <span aria-live="polite">{c(applied ? 'engineApplied' : 'engineTiming')}</span>
        <Button
          variant="primary"
          type="button"
          className={styles.primary}
          disabled={busy || blocked}
          onClick={() => void apply()}
        >
          {busy ? c('working') : c('applyEngine')}
        </Button>
      </SettingsFooter>
      <HistoryStorage />
    </div>
  )
}

function CodexUsage() {
  const { t, currentLanguage } = useI18n('llm')
  const [usage, setUsage] = useState<CodexUsageWindow[]>()
  const [loading, setLoading] = useState(false)
  const refresh = async () => {
    setLoading(true)
    try {
      setUsage(await window.electron.llm.getCodexUsage())
    } catch {
      setUsage([])
    } finally {
      setLoading(false)
    }
  }
  const duration = (minutes: number) => {
    const [unit, n] =
      minutes % 1440 === 0
        ? (['day', 1440] as const)
        : minutes % 60 === 0
          ? (['hour', 60] as const)
          : (['minute', 1] as const)
    return new Intl.NumberFormat(currentLanguage, { style: 'unit', unit, unitDisplay: 'long' }).format(minutes / n)
  }
  return (
    <div className={styles.codexUsage}>
      <Button type="button" variant="ghost" className={styles.link} disabled={loading} onClick={() => void refresh()}>
        {t('llm:configuration.' + (loading ? 'working' : usage ? 'refreshUsage' : 'viewUsage'))}
      </Button>
      <div aria-live="polite">
        {usage?.length === 0 && <p className={styles.hint}>{t('llm:configuration.usageUnknown')}</p>}
        {usage?.map(({ windowDurationMins, usedPercent, resetsAt }, i) => {
          const label = t('llm:configuration.usageWindow', {
            duration: duration(windowDurationMins),
            percent: usedPercent,
          })
          return (
            <div key={i} className={styles.usageWindow}>
              <span>{label}</span>
              <progress aria-label={label} value={usedPercent} max={100} />
              {resetsAt && (
                <span>
                  {t('llm:configuration.usageReset', {
                    time: new Date(resetsAt * 1000).toLocaleString(currentLanguage, {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    }),
                  })}
                </span>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function HistoryStorage() {
  const { t } = useI18n('janus')
  const [usage, setUsage] = useState<HistoryPage['usage']>()
  const [failed, setFailed] = useState(false)
  const history = window.electron.janusChat?.history
  if (!history) return null
  const size = (n: number) => (n / 1048576).toFixed(2) + ' MB'
  const refresh = async (clear = false) => {
    setFailed(false)
    try {
      // Cache usage is global. These operations never read or delete conversation messages.
      setUsage((await history({ root: '', topics: [], kind: clear ? 'clear' : 'usage' })).usage)
    } catch { setFailed(true) }
  }
  return <details className={records.storage} onToggle={event => { if (event.currentTarget.open) void refresh() }}>
    <summary>{t('janus:archive.storage')}<ChevronRight size={15} aria-hidden /></summary>
    {failed && <Button variant="plain" onClick={() => void refresh()}>{t('janus:archive.retry')}</Button>}
    {usage && <>
      <p>{t('janus:archive.usage', { disk: size(usage.disk), original: size(usage.original), index: size(usage.index), cache: size(usage.cache) })}</p>
      <Button variant="plain" className={records.action} onClick={() => void refresh(true)}>{t('janus:archive.clear')}</Button>
    </>}
  </details>
}
