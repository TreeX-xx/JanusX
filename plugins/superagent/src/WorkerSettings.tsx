// Notes: weave:workbench-appearance-settings and weave:agent-superagent-work-items
import { useEffect, useState } from 'react'
import { Button, Input, SettingsCheckbox, SettingsFooter, SettingsLoading, SettingsRow, SettingsSection, SettingsSurface, settingsStyles as styles } from '@janusx/ui'
import type { JsonValue } from '@janusx/plugin-sdk'
import { WeaveSettings } from './WeaveSettings'
import { WorkerProfile, type Profile } from './WorkerProfile'

export type Backend = 'codex' | 'claude'
export type SettingsCall = (method: string, input?: JsonValue) => Promise<JsonValue>
const backends: Backend[] = ['codex', 'claude']
type Policy = { defaultBackend: Backend; enabled: Backend[]; weave?: boolean; proactive?: boolean }
type Settings = Policy & { modelEfforts?: boolean; profiles: Record<Backend, Profile>; idle: number; capacity: number | null }
type Props = { call: SettingsCall; zh: boolean }

export function WorkerSettings({ call, zh }: Props) {
  const [initial, setInitial] = useState<Settings | null>(null)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    let active = true
    setError('')
    call('settings.read').then(result => {
      if (active) setInitial(result as Settings)
    }).catch(reason => { if (active) setError(String(reason)) })
    return () => { active = false }
  }, [call, revision])

  if (!initial && !error) return <SettingsLoading label={zh ? '加载中…' : 'Loading…'} />
  return <SettingsSurface layout="form" className={styles.panel}>
    {initial ? <Editor initial={initial} call={call} zh={zh} /> : <div>
      <p role="alert">{error}</p>
      <Button onClick={() => setRevision(value => value + 1)}>{zh ? '重新加载' : 'Reload'}</Button>
    </div>}
  </SettingsSurface>
}

function Editor({ initial, call, zh }: Props & { initial: Settings }) {
  const [saved, setSaved] = useState(initial)
  const [profiles, setProfiles] = useState(initial.profiles)
  const [policy, setPolicy] = useState<Policy>({ defaultBackend: initial.defaultBackend, enabled: initial.enabled, weave: initial.weave, proactive: initial.proactive })
  const [idle, setIdle] = useState(String(initial.idle))
  const [capacity, setCapacity] = useState(String(initial.capacity ?? ''))
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [error, setError] = useState('')
  const [resetKey, setResetKey] = useState(0)
  const text = (en: string, cn: string) => zh ? cn : en
  const busy = status === 'saving'
  const idleValid = Number.isInteger(+idle) && +idle >= 1 && +idle <= 10080
  const capacityValid = saved.capacity === null || (Number.isSafeInteger(+capacity) && +capacity >= 1)
  const idleError = text('Enter a whole number of minutes between 1 and 10080.', '请输入 1 到 10080 之间的整数分钟。')
  const capacityError = text('Enter a whole number greater than or equal to 1.', '请输入大于等于 1 的整数。')
  const edited = () => setError('')

  useEffect(() => {
    if (busy || error) return
    const workflowChanged = policy.weave !== saved.weave
    const adviceChanged = policy.proactive !== saved.proactive
    const policyChanged = workflowChanged || adviceChanged || policy.defaultBackend !== saved.defaultBackend
      || backends.some(id => policy.enabled.includes(id) !== saved.enabled.includes(id))
    const changedProfiles = backends.filter(id => profiles[id].model !== saved.profiles[id].model || profiles[id].effort !== saved.profiles[id].effort)
    const idleChanged = idleValid && +idle !== saved.idle
    const capacityChanged = capacityValid && saved.capacity !== null && +capacity !== saved.capacity
    if (!policyChanged && !changedProfiles.length && !idleChanged && !capacityChanged) return

    // Keep edits made during a write in the draft. The next pass compares them to confirmed writes.
    async function save() {
      setStatus('saving')
      let confirmed = saved
      try {
        for (const id of changedProfiles) {
          const profile = profiles[id]
          await call('settings.model', { terminal: id, model: profile.model, effort: profile.effort })
          confirmed = { ...confirmed, profiles: { ...confirmed.profiles, [id]: profile } }
        }
        if (policyChanged) {
          const update = { defaultBackend: policy.defaultBackend, enabled: policy.enabled,
            ...(adviceChanged && policy.proactive !== undefined ? { proactive: policy.proactive } : {}),
            ...(workflowChanged && policy.weave !== undefined ? { weave: policy.weave } : {}) }
          await call('settings.save', update)
          confirmed = { ...confirmed, ...update }
        }
        if (idleChanged) {
          await call('settings.idle', +idle)
          confirmed = { ...confirmed, idle: +idle }
        }
        if (capacityChanged) {
          await call('settings.capacity', +capacity)
          confirmed = { ...confirmed, capacity: +capacity }
        }
        setStatus('saved')
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : String(reason))
        setStatus('idle')
      } finally {
        setSaved(confirmed)
      }
    }
    void save()
  }, [busy, error, policy, profiles, saved, idle, idleValid, capacity, capacityValid, call])

  function restore() {
    setProfiles({ codex: { model: null, effort: null }, claude: { model: null, effort: null } })
    setIdle('30')
    setResetKey(key => key + 1)
    edited()
  }

  return <>
    <SettingsSection heading={text('Worker engines', 'Worker 引擎')}>
      {backends.map(id => <WorkerProfile key={id} backend={id} detailed={initial.modelEfforts} profile={profiles[id]} enabled={policy.enabled.includes(id)}
        isDefault={policy.defaultBackend === id} call={call} zh={zh} resetKey={resetKey}
        onProfile={profile => { setProfiles(current => ({ ...current, [id]: profile })); edited() }}
        onDefault={() => {
          setPolicy({ ...policy, defaultBackend: id, enabled: backends.filter(key => key === id || policy.enabled.includes(key)) })
          edited()
        }}
        onEnable={enabled => {
          setPolicy({ ...policy, enabled: backends.filter(key => key === id ? enabled : policy.enabled.includes(key)) })
          edited()
        }} />)}
    </SettingsSection>
    {initial.proactive !== undefined && <SettingsSection heading={text('SuperAgent advice', 'SuperAgent 建议')}>
      <SettingsRow><div className={styles.label}>
        <label className={styles.labelText} htmlFor="worker-proactive">{text('Proactive analysis', '主动思考')}</label>
        <p className={styles.hint} id="worker-proactive-hint">{text(
          'Use the conversation model for extra calls when a Worker asks a question, encounters a failure or misses a requirement. Suggestions stay on the work card. Only you can reply or approve.',
          'Worker 提问、遇到明确异常或交付有遗漏时，额外调用对话模型，在工作卡上提供建议。由你决定如何回答或操作。'
        )}</p>
      </div><SettingsCheckbox id="worker-proactive" aria-describedby="worker-proactive-hint" checked={policy.proactive === true}
        onChange={event => { setPolicy({ ...policy, proactive: event.target.checked }); edited() }} /></SettingsRow>
    </SettingsSection>}
    {initial.weave !== undefined && <WeaveSettings call={call} zh={zh} checked={policy.weave === true}
      onChange={weave => { setPolicy({ ...policy, weave }); edited() }} />}
    <SettingsSection className="worker-scheduling" heading={text('Worker scheduling', 'Worker 调度')}>
      <SettingsRow><div className={styles.label}>
        <label className={styles.labelText} htmlFor="worker-capacity">{text('Concurrency limit', '并发上限')}</label>
        <p className={styles.hint} id="capacity-hint">{saved.capacity === null ? text('Scheduling is unavailable.', '调度当前不可用。') :
          text('Shared across workspaces. Additional tasks wait in the queue.', '所有工作区共用名额，超出上限的任务会排队。')}</p>
      </div>
        <div className={styles.numberControl}><Input id="worker-capacity" type="number" className={styles.input} min={1} step={1} value={capacity}
          aria-invalid={!capacityValid} aria-describedby="capacity-hint" disabled={saved.capacity === null}
          onChange={event => { setCapacity(event.target.value); edited() }} />
          <span className={styles.unit}>{text('Workers', '个')}</span>
        </div>
      </SettingsRow>
      <SettingsRow><div className={styles.label}>
        <label className={styles.labelText} htmlFor="worker-idle">{text('Idle auto-close time', '空闲自动关闭时间')}</label>
        <p className={styles.hint} id="idle-hint">{text('Applies to completed, stopped Workers at the next check.', '仅回收已完成且确认停止的 Worker，下次检查时生效。')}</p>
      </div><div className={styles.numberControl}>
        <Input id="worker-idle" type="number" className={styles.input} min={1} max={10080} step={1} value={idle}
          aria-invalid={!idleValid} aria-describedby="idle-hint" onChange={event => { setIdle(event.target.value); edited() }} />
        <span className={styles.unit}>{text('minutes', '分钟')}</span>
      </div></SettingsRow>
    </SettingsSection>
    <SettingsFooter>
      {error || !idleValid || !capacityValid ? <span className={styles.status + ' ' + styles.statusError} role="alert">{error || (!idleValid ? idleError : capacityError)}</span> :
        <span className={status === 'saved' ? styles.status + ' ' + styles.statusSuccess : styles.status} role="status">{busy ? text('Saving…', '正在保存…') : status === 'saved' ? text('Saved', '已保存') : text('Auto-save', '自动保存')}</span>}
      <div className={styles.actions}>
        <Button variant="ghost" onClick={restore} title={text('Reset models, reasoning and the idle timeout (30 minutes)', '重置模型、推理强度和空闲时间（30 分钟）')}>{text('Reset models, reasoning and idle timeout', '重置模型、推理强度和空闲时间')}</Button>
        {error && <Button onClick={edited}>{text('Retry', '重试')}</Button>}
      </div>
    </SettingsFooter>
  </>
}
