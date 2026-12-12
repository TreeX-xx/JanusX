import { Button, Input, Select } from '@janusx/ui'
import { useId, useState } from 'react'
import { Check, FolderOpen, GitBranch, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { automationTargets, targetFields, targetKey, type AutomationDraft } from '../../../../shared/automations'
import { useI18n } from '@/i18n/useI18n'
import { useAutomationsStore } from '@/stores/automations'
import { useWorkspaceStore } from '@/stores/workspace'
import { isExternalWorkspaceRuntime } from '../../../../shared/workspace-runtime'

export function AutomationTargets({ draft, change, action }: {
  draft: AutomationDraft; change(next: AutomationDraft): void; action(fn: () => Promise<void>): Promise<void>
}) {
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
  const hasFolder = rows.some(row => row.source === 'folder')
  const replace = (next: typeof rows) => {
    const targets = next.map(({ baseline: _baseline, ...target }) => target)
    change({ ...draft, input: { ...draft.input, ...targetFields(targets) }, baselines: next.map(row => row.baseline) })
  }
  const add = () => {
    const unused = projects.find(project => !rows.some(row => row.workspaceId === project.id))
    const folder = rows.at(-1)?.source === 'folder'
    replace([...rows, { workspaceId: unused?.id ?? (folder ? '' : rows.at(-1)!.workspaceId),
      source: folder ? 'folder' : undefined, branch: unused && !folder ? 'main' : '', baseline: '' }])
  }
  const specified = rows.filter(row => row.workspaceId && (row.source === 'folder' || row.branch))
  const duplicate = new Set(specified.map(targetKey)).size !== specified.length
  return <section className="automation-form-section automation-targets">
    <div className="automation-targets-title">
      <h3><GitBranch size={14} />{t('automations.targets')}<span className="automation-count">{rows.length}</span></h3>
      <Button variant="ghost" className="automation-text-button" type="button" onClick={add}><Plus size={13} />{t('automations.addTarget')}</Button>
    </div>
    <p className="automation-field-hint">{t('automations.targetsHint')}</p>
    {hasFolder && <p className="automation-field-hint">{t('automations.folderHint')}</p>}
    {hasFolder && draft.input.tasks.some(task => task.kind === 'command') && <p role="alert" className="automation-error">{t('automations.removeGitCheck')}</p>}
    {rows.map((row, index) => {
      const patch = (changes: Partial<typeof row>) => replace(rows.map((item, at) => at === index ? { ...item, ...changes } : item))
      const folder = row.source === 'folder'
      const selected = projects.find(item => item.id === row.workspaceId)
      const missing = row.workspaceId && !selected
      const selectProject = (workspaceId: string) => {
        if (workspaceId !== '@register') return patch({ workspaceId, baseline: '' })
        void action(async () => {
          const selection = await window.electron.dialog.openDirectory()
          const path = selection.filePaths[0]
          if (selection.canceled || !path || useAutomationsStore.getState().draft !== draft) return
          const workspace = projects.find(project => project.path === path)
            ?? await window.electron.workspace.create({ name: path.split(/[/\\]/).pop() || 'Workspace', path })
          const store = useWorkspaceStore.getState()
          if (!store.workspaces.some(item => item.id === workspace.id)) store.addWorkspace(workspace)
          if (useAutomationsStore.getState().draft === draft) patch({ workspaceId: workspace.id, baseline: '' })
        })
      }
      return <div key={index} className="automation-target" role="group" aria-label={t('automations.targetNumber', { number: index + 1 })}>
        <div className="automation-source">
          <Button variant="ghost" aria-pressed={!folder} onClick={() => { if (folder) patch({ source: undefined, branch: 'main', baseline: '' }) }}>
            <GitBranch size={13} />{t('automations.gitTarget')}{!folder && <Check size={12} />}</Button>
          <Button variant="ghost" aria-pressed={folder} onClick={() => { if (!folder) patch({ source: 'folder', branch: '', baseline: '' }) }}>
            <FolderOpen size={13} />{t('automations.folderTarget')}{folder && <Check size={12} />}</Button>
        </div>
        <div className="automation-target-fields" data-folder={folder}>
          <label>{t('automations.project')}<Select role="combobox" ariaLabel={t('automations.project')}
            className="automation-project" showValueTitle value={row.workspaceId} placeholder={t('automations.selectProject')}
            onChange={selectProject}
            options={[...(missing ? [{ value: row.workspaceId, disabled: true, label: row.workspaceId }] : []),
              ...projects.map(item => ({ value: item.id, label: item.name })),
              { value: '@register', label: t('automations.registerFolder') }]} /></label>
          {!folder && <label>{t('automations.branch')}<Input list={listId + index} onFocus={() => void suggestBranches(row.workspaceId)} required maxLength={200} value={row.branch} placeholder="main" onChange={event => patch({ branch: event.target.value, baseline: '' })} />
            <datalist id={listId + index}>{branches[row.workspaceId]?.map(name => <option key={name} value={name} />)}</datalist></label>}
          {rows.length > 1 && <Button variant="ghost" type="button" className="automation-icon-button automation-delete" aria-label={t('automations.removeTarget', { number: index + 1 })} onClick={() => replace(rows.filter((_, at) => at !== index))}><Trash2 size={13} /></Button>}
        </div>
        {missing && <p className="automation-error">{t('automations.missingProject')}</p>}
        {folder && selected && <p className="automation-folder-path" title={selected.path}>{selected.path}</p>}
        {folder && draft.id && <Button variant="ghost" className="automation-text-button" aria-pressed={row.baseline === 'reset'}
          onClick={() => patch({ baseline: row.baseline === 'reset' ? '' : 'reset' })}>
          <RotateCcw size={12} />{t(row.baseline === 'reset' ? 'automations.undoFolderReset' : 'automations.resetFolder')}
        </Button>}
        {!folder && <details className="automation-advanced"  open={Boolean(row.baseline) || undefined}>
          <summary>{t('automations.baseline')}{row.baseline && <code> · {row.baseline.slice(0, 10)}</code>}</summary>
          <Input aria-label={t('automations.baseline')} value={row.baseline} placeholder="SHA" onChange={event => patch({ baseline: event.target.value.trim() })} />
          <p className="automation-field-hint">{t('automations.baselineHint')}</p>
        </details>}
      </div>
    })}
    {duplicate && <p className="automation-error" role="alert">{t('automations.duplicateTarget')}</p>}
  </section>
}
