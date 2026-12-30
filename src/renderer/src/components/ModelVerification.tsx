// weave:agent-models-native-login
import { useEffect, useState, useSyncExternalStore } from 'react'
import { Activity, CheckCircle2, CircleAlert, LoaderCircle } from 'lucide-react'
import { Button } from '@janusx/ui'
import type { AiModelRegistryEntry, ModelProbe, ProviderSettings } from '@janusx/llm-core'
import { matchAiModel } from '@janusx/llm-core/model-registry'
import { channelProtocol } from '../../../shared/llm-configuration'
import { useI18n } from '@/i18n/useI18n'
import styles from './LlmConfiguration.module.css'

interface Check {
  state: 'checking' | 'passed' | 'failed'
  time?: number
  latency?: number
  error?: string
}

// Session-only receipts. Don't keep credentials, response bodies or prompts in history.
const checks = new Map<string, Check>()
const listeners = new Set<() => void>()
let version = 0
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
function record(key: string, check: Check) {
  checks.delete(key)
  checks.set(key, check)
  if (checks.size > 256) checks.delete(checks.keys().next().value!)
  version++
  listeners.forEach(listener => listener())
}
const snapshot = () => version

export function useModelChecks(provider?: ProviderSettings) {
  const [hash, setHash] = useState<{ input: string; value: string }>()
  const input = provider && JSON.stringify([provider.id, channelProtocol(provider), provider.authType,
    provider.baseURL?.trim(), provider.apiKey, provider.organization, provider.vertexAI, provider.enabled !== false])
  useEffect(() => {
    if (!input) { setHash(undefined); return }
    let current = true
    void crypto.subtle.digest('SHA-256', new TextEncoder().encode(input)).then(buffer => {
      if (current) setHash({ input, value: Array.from(new Uint8Array(buffer)).join('.') })
    })
    return () => { current = false }
  }, [input])
  useSyncExternalStore(subscribe, snapshot)
  const revision = hash?.input === input ? hash?.value : undefined
  const key = (model: string, kind: ModelProbe) => JSON.stringify([revision, model.trim(), kind])
  const get = (model: string, kind: ModelProbe = 'text') => revision ? checks.get(key(model, kind)) : undefined
  const run = async (model: string, kind: ModelProbe = 'text') => {
    if (!revision || !provider || !model.trim() || get(model, kind)?.state === 'checking') return
    const id = key(model, kind)
    record(id, { state: 'checking' })
    try {
      const result = await window.electron.llm.testConnection({ ...provider, testModel: model.trim(), testKind: kind })
      record(id, result.success ? { state: 'passed', latency: result.latency, time: Date.now() }
        : { state: 'failed', error: diagnostic(result.error), time: Date.now() })
    } catch { record(id, { state: 'failed', error: 'network', time: Date.now() }) }
  }
  return { get, run, ready: !!revision }
}
type Checks = ReturnType<typeof useModelChecks>

export function diagnostic(error?: string) {
  const code = error?.match(/(?:HTTP |http_|\b)([45]\d\d)\b/i)?.[1]
  if (code) return 'http_' + code
  return ['timeout', 'network', 'quota', 'credentials', 'emptyReply', 'noToolCall', 'wrongColor',
    'invalidResponse', 'unsupported'].includes(error || '') ? error! : 'failed'
}

export function useCheckMessage() {
  const { t } = useI18n('llm')
  return (error: string) => {
    if (error.startsWith('http_')) {
      const status = error.slice(5)
      const id = ['400', '401', '402', '403', '404', '405', '408', '422', '429'].includes(status) ? error : 'http'
      return status + ' · ' + t('llm:configuration.diagnostics.' + id)
    }
    return t('llm:configuration.diagnostics.' + error)
  }
}

export function ProbeRow({ checks: store, model, disabled, compact = false, kind = 'text' }: {
  checks: Checks; model: string; disabled?: boolean; compact?: boolean; kind?: ModelProbe
}) {
  const { t, currentLanguage } = useI18n('llm')
  const message = useCheckMessage()
  const check = store.get(model, kind)
  const busy = check?.state === 'checking'
  const label = t('llm:configuration.probes.' + kind)
  const action = t('llm:configuration.' + (busy ? 'checking' : check ? 'recheck' : compact || kind !== 'text' ? 'verify' : 'verifyModel'))
  const when = check?.time && new Date(check.time).toLocaleTimeString(currentLanguage, { hour: '2-digit', minute: '2-digit' })
  return <div className={styles.probe} data-compact={compact}>
    <div className={styles.outcome} data-result={check?.state} aria-live="polite">
      {kind !== 'text' && <span>{label}</span>}
      {busy ? <span>{t('llm:configuration.waitReply')}</span>
        : check?.state === 'failed'
          ? <span role="alert"><CircleAlert size={15} />{message(check.error || 'failed')}</span>
          : check?.state === 'passed'
            ? <span><CheckCircle2 size={15} />{t('llm:configuration.' + (kind === 'text' ? 'replyReceived' : 'passed'))}
              {check.latency != null && ' · ' + check.latency + ' ms'}<time>{when}</time></span>
            : kind === 'text' && <span>{t('llm:configuration.untested')}</span>}
      {!compact && kind === 'text' && <small>{t('llm:configuration.requestHint')}</small>}
    </div>
    <Button size="small" className={styles.button} disabled={busy || !store.ready || disabled || !model.trim()}
      aria-label={compact || kind !== 'text' ? action + ' ' + (compact ? model : label) : action}
      onClick={() => void store.run(model, kind)}>
      {busy ? <LoaderCircle size={14} className={styles.spinning} /> : !compact && kind === 'text' && <Activity size={15} />}
      {action}
    </Button>
  </div>
}

export function ModelVerification({ checks, model, disabled }: { checks: Checks; model: string; disabled?: boolean }) {
  const { t, currentLanguage } = useI18n('llm')
  const [open, setOpen] = useState(false)
  const [catalog, setCatalog] = useState<AiModelRegistryEntry[]>()
  useEffect(() => {
    if (!open || catalog) return
    let active = true
    void window.electron.llm.getModelCatalog().then(snapshot => { if (active) setCatalog(snapshot.models) })
      .catch(() => { if (active) setCatalog([]) })
    return () => { active = false }
  }, [open, catalog])
  const info = open && model.trim() && catalog?.length ? matchAiModel(model.trim(), catalog) : null
  const entry = info && (info.confidence === 'exact' || info.confidence === 'high') ? info.match : null
  const context = entry?.effectiveContextWindow ?? entry?.contextLength
  const features = [
    context && t('llm:configuration.contextWindow', { size: context.toLocaleString(currentLanguage) }),
    entry?.inputModalities?.includes('image') && t('llm:configuration.probes.image'),
    entry?.supportedParameters?.includes('tools') && t('llm:configuration.probes.tools'),
  ].filter(Boolean)
  return <div className={styles.verification}>
    <ProbeRow checks={checks} model={model} disabled={disabled} />
    <details onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>{t('llm:configuration.capabilities')}</summary>
      {open && <>
        <p className={styles.hint}>{features.length ? t('llm:configuration.catalogInfo', { data: features.join(' · ') })
          : t('llm:configuration.noMetadata')}</p>
        {(['stream', 'tools', 'image'] as const).map(kind =>
          <ProbeRow key={kind} kind={kind} model={model} checks={checks} disabled={disabled} />)}
        <p className={styles.hint}>{t('llm:configuration.probeHint')}</p>
      </>}
    </details>
  </div>
}
