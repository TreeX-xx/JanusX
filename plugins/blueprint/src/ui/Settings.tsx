import { InputGroup } from '@janusx/ui'
import { ScrollArea, Input as SettingsInput, SettingsLoading, SettingsSurface, SettingsGroup, SettingsFieldset, SettingsRow, SettingsLabel, SettingsCheckbox, Button as SettingsButton } from '@janusx/ui'
import { t } from './i18n'
import { useEffect, useId, useRef, useState } from 'react'
import { z } from 'zod'
import {
  blueprintReviewSettingsSchema,
  type BlueprintReviewSettings,
  type BlueprintSettingsSnapshot,
  type ReviewConfigurationStatus,
} from '../shared/blueprint-review-settings'
import { call, plugin } from './client'
import { settingsText as reviewText } from './settings-text'
import { Select } from './Select'
import { Cpu, Eye, EyeOff, Minus, Plus, RefreshCw, Timer } from './SettingsIcons'
import { WorkflowXSettings } from './WorkflowXSettings'
import { settingsStyles } from '@janusx/ui'
import styles from './BlueprintSettingsPanel.module.css'
import './settings-surface.css'
import { Draft } from './draft'
import { SettingsAutosave, type SettingsSaveState } from './settings-autosave'
import type { LegacyDataMigration } from '../main/legacy-data'

const snapshotSchema = z.object({ value: blueprintReviewSettingsSchema, revision: z.string().regex(/^[a-f0-9]{64}$/) }).strict()
const draftSchema = z.object({ base: snapshotSchema, value: blueprintReviewSettingsSchema.extend({ automatic: z.object({ enabled: z.boolean(), commits: z.number() }).strict() }) }).strict()

export type Models = Array<{ id: string; name: string; models: Array<{ id: string; name: string }> }>
export function ModelSelect({
  models,
  value,
  change,
  getPortalContainer,
}: {
  models: Models
  value: { providerId: string; modelId: string }
  change(value: { providerId: string; modelId: string }): void
  getPortalContainer(): HTMLElement | null
}) {
  const [editModelId, setEditModelId] = useState(false)
  const availableModels = models.find(provider => provider.id === value.providerId)?.models ?? []
  const customModel = editModelId || Boolean(value.modelId && !availableModels.some(model => model.id === value.modelId))
  const manualLabel = t('手动输入模型 ID')
  return (
    <>
      <label className="bp-maintenance-field">
        {t('模型服务')}
        <Select
          role="combobox"
          ariaLabel={t('模型服务')}
          getPortalContainer={getPortalContainer}
          showValueTitle
          value={value.providerId}
          onChange={providerId => {
            if (providerId === value.providerId) return
            setEditModelId(false)
            change({ providerId, modelId: '' })
          }}
          options={[{ value: '', label: t('选择服务') }, ...models.map(provider => ({ value: provider.id, label: provider.name }))]}
        />
      </label>
      <label className="bp-maintenance-field">
        {t('模型')}
        <Select
          role="combobox"
          ariaLabel={t('模型')}
          getPortalContainer={getPortalContainer}
          showValueTitle
          value={customModel ? 'manual' : value.modelId && `model:${value.modelId}`}
          disabled={!value.providerId}
          placeholder={t('选择模型')}
          onChange={selection => {
            setEditModelId(selection === 'manual')
            if (selection !== 'manual') change({ ...value, modelId: selection.slice('model:'.length) })
          }}
          options={[
            ...availableModels.map(model => ({ value: `model:${model.id}`, label: model.name })),
            { value: 'manual', label: manualLabel },
          ]}
        />
      </label>
      {customModel && value.providerId && <label className="bp-maintenance-field">
        {manualLabel}
        <SettingsInput
          aria-label={manualLabel}
          value={value.modelId}
          onChange={(event) => change({ ...value, modelId: event.target.value })}
        />
      </label>}
    </>
  )
}

export function BlueprintSettingsPage() {
  return <main className="blueprint-plugin settings-only"><ScrollArea className="settings-surface" data-jx-settings-scroll=""><Settings /></ScrollArea></main>
}

export function Settings() {
  const id = useId()
  const [providers, setProviders] = useState<Models>([])
  const [status, setStatus] = useState<ReviewConfigurationStatus | null>(null)
  const [testing, setTesting] = useState(false)
  const [checkRevision, setCheckRevision] = useState(0)
  const [key, setKey] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [credentialConfigured, setCredentialConfigured] = useState(false)
  const [credentialSaving, setCredentialSaving] = useState(false)
  const [credentialError, setCredentialError] = useState('')
  const [credentialRevision, setCredentialRevision] = useState(0)
  const latestCredentialRevision = useRef(0)
  const credentialQueue = useRef(Promise.resolve())
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    let active = true
    const refresh = () => { void call<Models>('models.catalog').then(value => { if (active) setProviders(value) }).catch(error => { if (active) setNotice(String(error)) }) }
    refresh()
    void call<{ configured: boolean }>('settings.credential-status').then(value => { if (active) setCredentialConfigured(value.configured) }).catch(error => { if (active) setCredentialError(String(error)) })
    window.addEventListener('focus', refresh)
    return () => { active = false; mounted.current = false; window.removeEventListener('focus', refresh) }
  }, [])
  useEffect(() => {
    if (!credentialRevision) return
    const timer = setTimeout(() => {
      credentialQueue.current = credentialQueue.current.catch(() => {}).then(async () => {
        try {
          const result = await call<{ configured: boolean }>('settings.credential-set', { value: key })
          if (mounted.current && latestCredentialRevision.current === credentialRevision) { setCredentialConfigured(result.configured); setCheckRevision(value => value + 1) }
        } catch (error) { if (mounted.current && latestCredentialRevision.current === credentialRevision) setCredentialError(String(error)) }
        finally { if (mounted.current && latestCredentialRevision.current === credentialRevision) setCredentialSaving(false) }
      })
    }, 350)
    return () => clearTimeout(timer)
  }, [credentialRevision])
  const [settings, setValue] = useState<BlueprintReviewSettings>(),
    [base, setBase] = useState<BlueprintSettingsSnapshot>(),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false)
  const draft = useRef<Draft>()
  const draftSequence = useRef(0)
  const [draftStatus, setDraftStatus] = useState<'saving' | 'saved' | 'failed'>()
  const [saveState, setSaveState] = useState<SettingsSaveState>()
  const autosave = useRef<SettingsAutosave>()
  const latest = useRef<BlueprintReviewSettings>()
  const [migration, setMigration] = useState<LegacyDataMigration>()
  draft.current ??= new Draft(plugin().storage, 'blueprint-settings-draft')
  useEffect(() => {
    let alive = true
    void call<LegacyDataMigration>('migration.status').then(value => { if (alive) setMigration(value) }).catch(() => {})
    void Promise.all([call<BlueprintSettingsSnapshot>('settings.snapshot'), draft.current!.read()])
      .then(([current, stored]) => {
        if (!alive) return
        autosave.current = new SettingsAutosave(current, async (value, expectedRevision) => {
          await call('settings.update', { value, expectedRevision })
          const snapshot = await call<BlueprintSettingsSnapshot>('settings.snapshot')
          if (JSON.stringify(snapshot.value) !== JSON.stringify(value)) throw new Error('RESOURCE_CHANGED')
          return snapshot
        }, state => {
          if (!alive) return
          setSaveState(state)
          if (state.snapshot) {
            setBase(state.snapshot)
            const value = latest.current
            const stored = !value || JSON.stringify(value) === JSON.stringify(state.snapshot.value) ? null : { base: state.snapshot, value }
            void draft.current!.write(stored).catch(() => {
              autosave.current?.pause(); setDraftStatus('failed')
              setNotice(t('草稿保存失败或已被其它页面修改。当前修改仍保留在此页面，请勿关闭。'))
            })
          }
        })
        const parsed = draftSchema.safeParse(stored)
        if (parsed.success && JSON.stringify(parsed.data.value) !== JSON.stringify(current.value)) {
          setValue(parsed.data.value)
          latest.current = parsed.data.value
          setBase(parsed.data.base)
          if (parsed.data.base.revision === current.revision) autosave.current.change(parsed.data.value)
          else autosave.current.pause()
          setNotice(
            parsed.data.base.revision === current.revision
              ? t('已恢复此页面的设置草稿')
              : t('已恢复草稿，但设置已在其它页面修改；请核对后重新载入已保存设置。'),
          )
        } else {
          setValue(current.value)
          latest.current = current.value
          setBase(current)
        }
      })
      .catch((error) => {
        if (alive) setNotice(String(error))
      })
    return () => {
      alive = false
      autosave.current?.dispose()
    }
  }, [])
  const setSettings = (value: BlueprintReviewSettings, delay = 350) => {
    setValue(value)
    latest.current = value
    setNotice('')
    if (base) {
      const sequence = ++draftSequence.current
      setDraftStatus('saving')
      void draft.current!.write({ base, value }).then(() => {
        if (sequence === draftSequence.current) setDraftStatus('saved')
      }).catch(() => {
        if (sequence !== draftSequence.current) return
        setDraftStatus('failed')
        autosave.current?.pause()
        setNotice(t('草稿保存失败或已被其它页面修改。当前修改仍保留在此页面，请勿关闭。'))
      })
    }
    autosave.current?.change(value, delay)
  }
  const action = async (task: () => Promise<void>) => {
    setBusy(true)
    setNotice('')
    try {
      await task()
    } catch (error) {
      setNotice(String(error))
    } finally {
      setBusy(false)
    }
  }
  const dirty = !!settings && !!base && JSON.stringify(base.value) !== JSON.stringify(settings)
  const saving = credentialSaving || saveState?.phase === 'saving' || saveState?.phase === 'pending'
  useEffect(() => {
    setTesting(false)
    if (!settings || !base || dirty || saving || credentialError || saveState?.phase === 'failed' || saveState?.phase === 'invalid') return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      setTesting(true)
      void call<ReviewConfigurationStatus>('settings.check', null, controller.signal).then(value => {
        if (!controller.signal.aborted) setStatus(value)
      }).catch(error => { if (!controller.signal.aborted) setNotice(String(error)) })
        .finally(() => { if (!controller.signal.aborted) setTesting(false) })
    }, 800)
    return () => { clearTimeout(timer); controller.abort() }
  }, [base, dirty, saving, providers, checkRevision, credentialError, saveState?.phase])
  if (!settings || !base) return notice ? <p role="status">{notice}</p> : <SettingsLoading label={t('加载中…')} />
  const change = (value: BlueprintReviewSettings) => {
    setStatus(null)
    setSettings(value, value.automatic.enabled !== settings.automatic.enabled || value.jev.enabled !== settings.jev.enabled ? 0 : 350)
  }
  const credential = (value: string) => {
    setKey(value); if (!value) setShowKey(false)
    setCredentialSaving(true); setCredentialError(''); setStatus(null)
    setCredentialRevision(++latestCredentialRevision.current)
  }
  const changeCommits = (commits: number) => {
    if (Number.isInteger(commits) && commits >= 1 && commits <= 10000 && commits !== settings.automatic.commits)
      change({ ...settings, automatic: { ...settings.automatic, commits } })
  }
  const selected = providers.find(provider => provider.id === settings.generation.providerId)
  const label = (value: string) => reviewText('blueprint:review.' + value)
  const error = credentialError || (saveState?.phase === 'failed' ? saveState.error : '')
  const saveMessage = saving ? reviewText('blueprint:review.saving') : !dirty && saveState?.phase === 'saved' ? t('已保存')
    : dirty ? draftStatus === 'saving' ? t('正在保存草稿，请保留当前页面…') : t('草稿已保存；重新打开此页面可恢复') : ''
  const reload = () => void action(async () => {
    autosave.current?.pause()
    await draft.current!.read(); await draft.current!.write(null)
    const current = await call<BlueprintSettingsSnapshot>('settings.snapshot')
    setValue(current.value); latest.current = current.value; setBase(current)
    autosave.current?.reset(current); setSaveState(undefined); setStatus(null)
    setNotice(t('已载入保存的设置'))
  })
  return (
    <SettingsSurface layout="form" className={`blueprint-settings ${settingsStyles.panel} ${styles.panel}`}>
      <div className={styles.intro}>
        <h2 className="settings-heading">{t('蓝图设置')}</h2>
        <p className={settingsStyles.hint}>{reviewText('blueprint:review.settingsIntro')}</p>
        <p className={settingsStyles.status} role="status">{saveMessage}</p>
      </div>
      {Object.values(migration?.steps ?? {}).some(step => step.state === 'imported') && <p className={settingsStyles.hint} role="status">{t('已导入旧版蓝图数据，原文件已保留。迁移时自动审核保持关闭，请核对设置后自行启用。')}</p>}
      {error && <p className={`${settingsStyles.hint} ${settingsStyles.statusError}`} role="alert">{error}</p>}
      {notice && <p className={settingsStyles.hint} role="status">{notice}</p>}
      <SettingsFieldset className={`${settingsStyles.section} ${styles.section}`} disabled={busy} aria-labelledby={`${id}-models`}>
        <h3 className={settingsStyles.sectionTitle} id={`${id}-models`}><Cpu size={14} aria-hidden="true" />{reviewText('blueprint:review.models')}</h3>
        <SettingsGroup>
          <p className={settingsStyles.hint}>{reviewText('blueprint:review.modelRoles')}</p>
          <SettingsRow className={styles.fieldRow}>
            <span className={settingsStyles.labelText}>{reviewText('blueprint:review.generationProvider')}</span>
            <Select
              ariaLabel={reviewText('blueprint:review.generationProvider')}
              value={settings.generation.providerId}
              disabled={busy}
              onChange={providerId => change({ ...settings, generation: { providerId, modelId: '' } })}
              options={[
                { value: '', label: reviewText('blueprint:review.chooseProvider') },
                ...(settings.generation.providerId && !selected ? [{ value: settings.generation.providerId, label: reviewText('blueprint:review.providerUnavailable') }] : []),
                ...providers.map(provider => ({ value: provider.id, label: provider.name })),
              ]}
            />
          </SettingsRow>
          <SettingsRow className={styles.fieldRow}>
            <span className={settingsStyles.labelText}>{reviewText('blueprint:review.generationModel')}</span>
            <Select
              ariaLabel={reviewText('blueprint:review.generationModel')}
              value={settings.generation.modelId}
              disabled={busy}
              onChange={modelId => change({ ...settings, generation: { ...settings.generation, modelId } })}
              options={[
                { value: '', label: reviewText('blueprint:review.chooseModel') },
                ...(settings.generation.modelId && !selected?.models.some(model => model.id === settings.generation.modelId) ? [{ value: settings.generation.modelId, label: `${settings.generation.modelId} ${reviewText('blueprint:review.modelUnavailable')}` }] : []),
                ...(selected?.models.map(model => ({ value: model.id, label: model.name })) ?? []),
              ]}
            />
          </SettingsRow>
          <div className={styles.jev}>
            <SettingsLabel className={settingsStyles.row}>
              <span className={settingsStyles.labelText}>{reviewText('blueprint:review.enableJev')}</span>
              <SettingsCheckbox checked={settings.jev.enabled} onChange={event => change({ ...settings, jev: { ...settings.jev, enabled: event.target.checked } })} />
            </SettingsLabel>
            {settings.jev.enabled && <>
              <SettingsLabel className={styles.fieldRow}>
                <span className={settingsStyles.labelText}>{reviewText('blueprint:review.jevEndpoint')}</span>
                <SettingsInput className={styles.input} value={settings.jev.endpoint} spellCheck={false} onChange={event => change({ ...settings, jev: { ...settings.jev, endpoint: event.target.value } })} />
              </SettingsLabel>
              <SettingsLabel className={styles.fieldRow}>
                <span className={settingsStyles.labelText}>{reviewText('blueprint:review.jevModel')}</span>
                <SettingsInput className={styles.input} value={settings.jev.model} spellCheck={false} onChange={event => change({ ...settings, jev: { ...settings.jev, model: event.target.value } })} />
              </SettingsLabel>
              <SettingsRow className={styles.fieldRow}>
                <label className={settingsStyles.labelText} htmlFor={`${id}-jev-key`}>{reviewText('blueprint:review.jevCredential')}</label>
                <InputGroup className={styles.credentialInput}>
                  <SettingsInput id={`${id}-jev-key`} className={styles.input} type={showKey ? 'text' : 'password'} autoComplete="off" spellCheck={false} value={key} placeholder={reviewText(credentialConfigured ? 'blueprint:review.credentialConfigured' : 'blueprint:review.credentialPlaceholder')} onChange={event => credential(event.target.value)} />
                  <SettingsButton variant="ghost" size="icon" className={styles.eyeButton} type="button" disabled={saving || !key} aria-label={showKey ? reviewText('blueprint:review.hideCredential') : reviewText('blueprint:review.showCredential')} aria-pressed={showKey} onClick={() => setShowKey(value => !value)}>
                    {showKey ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
                  </SettingsButton>
                </InputGroup>
                {credentialConfigured && <SettingsButton className={`credential-clear`} type="button" disabled={credentialSaving} onClick={() => credential('')}>{t('清除凭据')}</SettingsButton>}
              </SettingsRow>
            </>}
          </div>
          <div className={styles.feedback}>
            <div className={styles.feedbackText} role="status">
              <p className={settingsStyles.hint}>{testing ? reviewText('blueprint:review.testing') : status ? reviewText('blueprint:review.configurationResult', { generation: label(status.generation.status), jev: label(status.jev.status) }) : reviewText('blueprint:review.waiting')}</p>
              {status?.generation.message && <p className={settingsStyles.hint}>{status.generation.reason ? reviewText(`blueprint:review.connectionFailure.${status.generation.reason}`) : status.generation.message}{status.generation.httpStatus ? ` (HTTP ${status.generation.httpStatus})` : ''}</p>}
              {status?.jev.message && <p className={settingsStyles.hint}>{status.jev.message}</p>}
            </div>
            <SettingsButton type="button" disabled={testing || saving || dirty} onClick={() => { setNotice(''); setCheckRevision(value => value + 1) }}>
              <RefreshCw size={12} aria-hidden="true" />{reviewText('blueprint:review.retest')}
            </SettingsButton>
          </div>
        </SettingsGroup>
      </SettingsFieldset>
      <SettingsFieldset className={`${settingsStyles.section} ${styles.section}`} disabled={busy} aria-labelledby={`${id}-automatic`}>
        <h3 className={settingsStyles.sectionTitle} id={`${id}-automatic`}><Timer size={14} aria-hidden="true" />{reviewText('blueprint:review.automatic')}</h3>
        <SettingsGroup>
          <SettingsLabel className={settingsStyles.row}>
            <span className={settingsStyles.labelText}>{reviewText('blueprint:review.automaticEnable')}</span>
            <SettingsCheckbox checked={settings.automatic.enabled} aria-describedby={`${id}-automatic-help`}
                disabled={!settings.automatic.enabled && (saving || status?.generation.status !== 'ready')}
                onChange={event => change({ ...settings, automatic: { ...settings.automatic, enabled: event.target.checked } })} />
          </SettingsLabel>
          <SettingsRow className={settingsStyles.row}>
            <label className={settingsStyles.labelText} htmlFor={`${id}-commits`}>{reviewText('blueprint:review.automaticCommits')}</label>
            <InputGroup className={styles.numberControl}>
              <SettingsButton variant="ghost" size="icon" className={styles.stepButton} type="button" aria-label={reviewText('blueprint:review.decreaseAutomaticCommits')}
                disabled={settings.automatic.commits <= 1} onClick={() => changeCommits(settings.automatic.commits - 1)}>
                <Minus size={14} aria-hidden="true" />
              </SettingsButton>
              <SettingsInput id={`${id}-commits`} className={`${styles.input} ${styles.numberInput}`} type="number" inputMode="numeric" min={1} max={10000} step={1} value={settings.automatic.commits}
                onChange={event => changeCommits(Number(event.target.value))} />
              <SettingsButton variant="ghost" size="icon" className={styles.stepButton} type="button" aria-label={reviewText('blueprint:review.increaseAutomaticCommits')}
                disabled={settings.automatic.commits >= 10000} onClick={() => changeCommits(settings.automatic.commits + 1)}>
                <Plus size={14} aria-hidden="true" />
              </SettingsButton>
            </InputGroup>
          </SettingsRow>
          <p className={settingsStyles.hint} id={`${id}-automatic-help`}>{reviewText('blueprint:review.automaticHelp')}</p>
        </SettingsGroup>
      </SettingsFieldset>
      {dirty && (saveState?.phase === 'failed' || draftStatus === 'failed' || notice) && <div className={settingsStyles.actions}>
        <SettingsButton type="button" disabled={busy || saving} onClick={reload}>{t('放弃草稿并重新载入')}</SettingsButton>
      </div>}
      <WorkflowXSettings />
    </SettingsSurface>
  )
}
