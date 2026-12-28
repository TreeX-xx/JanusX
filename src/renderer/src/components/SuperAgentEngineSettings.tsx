// weave:agent-superagent-engines
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button, Input, SettingsFooter } from '@janusx/ui'
import { LogIn, RefreshCw } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { channelModel, channelModels, type LlmConfiguration } from '../../../shared/llm-configuration'
import {
  CODEX_DEFAULT,
  CODEX_ENGINE,
  superAgentSelection,
  type CodexStatus,
  type CodexUsageWindow,
  type SuperAgentSelection,
} from '../../../shared/superagent-engine'
import { Select } from './ui/Select'
import styles from './LlmConfiguration.module.css'

interface Props {
  config: LlmConfiguration
  busy: boolean
  act: (operation: () => Promise<void>) => Promise<void>
  onApplied: () => Promise<void>
  clearFeedback: () => void
}

export function SuperAgentEngineSettings({ config, busy, act, onApplied, clearFeedback }: Props) {
  const { t } = useI18n('llm')
  const c = (key: string, values?: Record<string, unknown>) => t('llm:configuration.' + key, values)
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
  const missingProvider = !!draft && !native && (!provider || provider.enabled === false)
  const missingModel = native && !!catalog && draft.modelId !== CODEX_DEFAULT && !catalog.models.includes(draft.modelId)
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
      await onApplied()
    })
  const blocked =
    draft === undefined ||
    missingProvider ||
    (draft !== null && !superAgentSelection(draft)) ||
    (native && (checking || !catalog || missingModel))
  const account = catalog?.plan ? 'ChatGPT ' + catalog.plan[0]!.toUpperCase() + catalog.plan.slice(1) : 'ChatGPT'
  const state = status?.state || 'unavailable'
  const defaultOption = c('cliDefault') + (catalog?.defaultModel ? ' · ' + catalog.defaultModel : '')
  return (
    <div className={`${styles.bindingPanel} ${styles.superAgentPanel}`} ref={panel}>
      <div className={styles.panelHeading}>
        <h4>SuperAgent</h4>
        <span>{c('internal')}</span>
      </div>
      <div className={styles.fields}>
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
              onChange={(modelId) => change({ ...draft, modelId })}
            />
          </label>
        )}
        {draft && provider && (
          <label className={styles.field}>
            <span>{c('model')}</span>
            <Input
              aria-label={c('model')}
              disabled={busy}
              value={draft.modelId}
              placeholder={c('modelPlaceholder')}
              onChange={(event) => change({ ...draft, modelId: event.target.value })}
            />
            {channelModels(provider).length > 0 && (
              <Select
                ariaLabel={c('availableModels')}
                value={draft.modelId}
                disabled={busy}
                options={channelModels(provider).map((value) => ({ value, label: value }))}
                onChange={(modelId) => change({ ...draft, modelId })}
              />
            )}
          </label>
        )}
      </div>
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
            {catalog?.reasoningEffort && (
              <span className={styles.badge}>{c('cliReasoning', { effort: catalog.reasoningEffort })}</span>
            )}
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
      <SettingsFooter sticky={false} className={styles.footer}>
        <span>{c('engineTiming')}</span>
        <Button
          variant="primary"
          type="button"
          className={styles.primary}
          disabled={busy || blocked}
          onClick={() => void apply()}
        >
          {busy ? c('working') : c('apply')}
        </Button>
      </SettingsFooter>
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
