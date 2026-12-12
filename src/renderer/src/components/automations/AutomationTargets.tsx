import { Button, Input, Select } from '@janusx/ui'
import { useId, useState } from 'react'
import { GitBranch, Plus, Trash2 } from 'lucide-react'
import { automationTargets, targetFields, targetKey, type AutomationDraft } from '../../../../shared/automations'
import { useI18n } from '@/i18n/useI18n'
import { useWorkspaceStore } from '@/stores/workspace'
import { isExternalWorkspaceRuntime } from '../../../../shared/workspace-runtime'

export function AutomationTargets({ draft, change }: { draft: AutomationDraft; change(next: AutomationDraft): void }) {
  const { t } = useI18n('common')
  const listId = useId()
  const [branches, setBranches] = useState<Record<string, string[]>>({})
  const suggestBranches = async (id: string) => {
    if (!id) return
    const names = await window.electron.automations!.branches(id).catch(() => [])
    setBranches(current => ({ ...current, [id]: names }))
  }
  const projects = useWorkspaceStore(state => state.workspaces).filter(item => !isExternalWorkspaceRuntime(item.runtime))
  const rows = automationTargets(draft.input).map((target, index) => ({ ...target, baseline: draft.baselines?.[index] ?? '' }))
  const replace = (next: typeof rows) => {
    const targets = next.map(({ workspaceId, branch }) => ({ workspaceId, branch }))
    change({ ...draft, input: { ...draft.input, ...targetFields(targets) }, baselines: next.map(row => row.baseline) })
  }
  const add = () => {
    const unused = projects.find(project => !rows.some(row => row.workspaceId === project.id))
    replace([...rows, { workspaceId: unused?.id ?? rows.at(-1)!.workspaceId, branch: unused ? 'main' : '', baseline: '' }])
  }
  const duplicate = new Set(rows.map(targetKey)).size !== rows.length
  return <section className="automation-form-section automation-targets">
    <div className="automation-targets-title">
      <h3><GitBranch size={14} />{t('automations.targets')}<span className="automation-count">{rows.length}</span></h3>
      <Button variant="ghost" className="automation-text-button" type="button" onClick={add}><Plus size={13} />{t('automations.addTarget')}</Button>
    </div>
    <p className="automation-field-hint">{t('automations.targetsHint')}</p>
    {rows.map((row, index) => {
      const patch = (changes: Partial<typeof row>) => replace(rows.map((item, at) => at === index ? { ...item, ...changes } : item))
      const missing = row.workspaceId && !projects.some(item => item.id === row.workspaceId)
      return <div key={index} className="automation-target" role="group" aria-label={t('automations.targetNumber', { number: index + 1 })}>
        <div className="automation-target-fields">
          <label>{t('automations.project')}<Select role="combobox" ariaLabel={t('automations.project')}
            className="automation-project" showValueTitle value={row.workspaceId} placeholder={t('automations.selectProject')}
            onChange={workspaceId => patch({ workspaceId, baseline: '' })}
            options={[...(missing ? [{ value: row.workspaceId, disabled: true, label: row.workspaceId }] : []),
              ...projects.map(item => ({ value: item.id, label: item.name }))]} /></label>
          <label>{t('automations.branch')}<Input list={listId + index} onFocus={() => void suggestBranches(row.workspaceId)} required maxLength={200} value={row.branch} placeholder="main" onChange={event => patch({ branch: event.target.value, baseline: '' })} />
            <datalist id={listId + index}>{branches[row.workspaceId]?.map(name => <option key={name} value={name} />)}</datalist></label>
          {rows.length > 1 && <Button variant="ghost" type="button" className="automation-icon-button automation-delete" aria-label={t('automations.removeTarget', { number: index + 1 })} onClick={() => replace(rows.filter((_, at) => at !== index))}><Trash2 size={13} /></Button>}
        </div>
        {missing && <p className="automation-error">{t('automations.missingProject')}</p>}
        <details className="automation-advanced" open={Boolean(row.baseline) || undefined}>
          <summary>{t('automations.baseline')}{row.baseline && <code> · {row.baseline.slice(0, 10)}</code>}</summary>
          <Input aria-label={t('automations.baseline')} value={row.baseline} placeholder="SHA" onChange={event => patch({ baseline: event.target.value.trim() })} />
          <p className="automation-field-hint">{t('automations.baselineHint')}</p>
        </details>
      </div>
    })}
    {duplicate && <p className="automation-error" role="alert">{t('automations.duplicateTarget')}</p>}
  </section>
}
