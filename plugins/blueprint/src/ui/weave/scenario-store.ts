// weave:blueprint-scenarios
import type { JsonValue, PluginStoredValue } from '@janusx/plugin-sdk'
import { useEffect, useRef, useState } from 'react'
import { scenarioFile, scenarioKeys, type ScenarioFile } from '../../shared/scenario'
import { plugin } from '../client'
import { t } from '../i18n'

export type ScenarioEntry = { slot: number; revision: number; file: ScenarioFile }
type Slot = Omit<ScenarioEntry, 'file'> & { file?: ScenarioFile }
export function useScenarios() {
  const [slots, setSlots] = useState<Slot[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const life = useRef<AbortController>()
  useEffect(() => {
    const scope = new AbortController()
    life.current = scope
    const receive = (values: Record<string, PluginStoredValue>) => {
      if (scope.signal.aborted) return
      const updates = scenarioKeys.map((key, i) => {
        const value = values[key]
        if (!value) return
        try { return { slot: i + 1, revision: value.revision, file: value.found ? scenarioFile(value.value) : undefined } }
        catch { setError(t('推演文件格式不正确')) }
      })
      setSlots(old => updates.map((slot, i) => !slot || old[i]?.revision >= slot.revision ? old[i] : slot))
    }
    void plugin().storage.watch({ keys: scenarioKeys }, receive, { signal: scope.signal })
      .then(result => receive(result.values)).catch(() => { if (!scope.signal.aborted) setError(t('无法载入推演')) })
    return () => scope.abort()
  }, [])
  async function update(slot: Slot, next?: ScenarioFile) {
    const signal = life.current!.signal
    setBusy(true); setError('')
    try {
      const params = { key: scenarioKeys[slot.slot - 1], expectedRevision: slot.revision }
      const result = next ? await plugin().storage.set({ ...params, value: JSON.parse(JSON.stringify(scenarioFile(next))) as JsonValue }, { signal })
        : await plugin().storage.delete(params, { signal })
      signal.throwIfAborted()
      setSlots(old => old.map(row => row?.slot === slot.slot && row.revision < result.revision
        ? { slot: row.slot, file: next, revision: result.revision } : row))
      return true
    } catch (cause) {
      if (!signal.aborted) setError(/QUOTA|LIMIT/.test(String(cause))
        ? t('本地空间不足，请导出后再清理推演。') : t('推演已变化或无法保存，请核对最新版本。'))
      return false
    } finally { if (!signal.aborted) setBusy(false) }
  }
  const entries = slots.filter((s): s is ScenarioEntry => !!s?.file)
    .sort((a, b) => b.file.versions.at(-1)!.created - a.file.versions.at(-1)!.created)
  return { entries, ready: slots.length > 0, empty: slots.find(s => s && !s.file), update, busy, error, clear: () => setError('') }
}
