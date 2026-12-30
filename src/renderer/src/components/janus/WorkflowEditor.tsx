import { useEffect, useState } from 'react'
import { ArrowRight, ChevronLeft, GitBranch, Plus, RotateCcw, Search, Trash2, UserRound, X } from 'lucide-react'
import { Button, Input, ScrollArea, Select, SettingsCheckbox, Textarea } from '@janusx/ui'
import { useTranslation } from 'react-i18next'
import type { ProjectWorkflowDefinition } from '../../../../shared/project-workflow'
import type { SuperAgentWorkflowNodePlan as Node, WorkflowDecision } from '../../../../shared/superagent-workflow'
import { applyDescription, defaultGate, parseReferences, possibleDependencies, simpleLayout, validateForm, withProposals, type WorkflowForm } from './workflowForm'
import { WorkflowPreview } from './WorkflowPreview'
import styles from './WorkflowEditor.module.css'

type Change = (values: Partial<WorkflowForm>) => void
const toggle = (keys: string[], key: string) => keys.includes(key) ? keys.filter(k => k !== key) : [...keys, key]

function Engine({ node, update, disabled }: { node: Node; update(backend: Node['workerBackend']): void; disabled?: boolean }) {
  const { t } = useTranslation('janus')
  return <Select ariaLabel={node.label + ' · ' + t('orchestration.engine')} value={node.workerBackend ?? ''} disabled={disabled}
    options={[{ value: '', label: t('orchestration.default') }, { value: 'claude', label: 'Claude' }, { value: 'codex', label: 'Codex' }]}
    appearance="unstyled" className={styles.select} onChange={value => update((value || undefined) as Node['workerBackend'])} />
}

function DecisionFields({ gate, nodes, update, remove }: {
  gate: WorkflowDecision; nodes: Node[]; update(next: WorkflowDecision): void; remove(): void
}) {
  const { t } = useTranslation('janus')
  const changeOption = (i: number, change: Partial<WorkflowDecision['options'][number]>) =>
    update({ ...gate, options: gate.options.map((opt, j) => j === i ? { ...opt, ...change } : opt) })
  return <section className={styles.step}>
    <div className={styles.row}><UserRound size={14} />{t('orchestration.decisionQuestion')}<span />
      <Button variant="plain" aria-label={t('orchestration.removeDecision')} onClick={remove}><Trash2 size={13} /></Button></div>
    <Input aria-label={t('orchestration.decisionQuestion')} value={gate.question} maxLength={512} onChange={e => update({ ...gate, question: e.target.value })} />
    {gate.options.map((option, i) => <div key={option.key} className={styles.row}>
      <Input aria-label={t('orchestration.optionName') + ' ' + (i + 1)} value={option.label} maxLength={160} onChange={e => changeOption(i, { label: e.target.value })} />
      <Select appearance="unstyled" className={styles.select} ariaLabel={t('orchestration.decisionSource') + ' ' + (i + 1)}
        options={nodes.filter(row => !gate.targets.includes(row.key)).map(row => ({ value: row.key, label: row.label }))}
        value={option.sourceKey} onChange={sourceKey => changeOption(i, { sourceKey })} />
      {gate.options.length > 2 && <Button variant="plain" aria-label={t('orchestration.removeOption')} onClick={() =>
        update({ ...gate, options: gate.options.filter(row => row !== option) })}><X size={13} /></Button>}
    </div>)}
    {gate.options.length < 8 && <Button variant="plain" onClick={() => update({ ...gate, options: [...gate.options,
      { key: crypto.randomUUID(), label: '', sourceKey: gate.options[0].sourceKey }] })}><Plus size={12} />{t('orchestration.addOption')}</Button>}
    <small>{t('orchestration.decisionTargets')}</small>
    <div className={styles.checks}>{nodes.filter(node => node.dependencies.length).map(row => <label key={row.key}>
      <SettingsCheckbox checked={gate.targets.includes(row.key)} onChange={() => update({ ...gate, targets: toggle(gate.targets, row.key) })} />{row.label}</label>)}</div>
  </section>
}

function Steps({ form, change, changeNode }: { form: WorkflowForm; change: Change; changeNode(index: number, values: Partial<Node>): void }) {
  const { t } = useTranslation('janus')
  const { nodes, decisions = [] } = form
  const locked = Boolean(form.sourceWorkflowId)
  const target = nodes.find(node => node.dependencies.length)
  return <div className={styles.advanced}>
    {nodes.map((node, i) => {
      const parents = possibleDependencies(nodes, node.key)
      return <section className={styles.step} key={node.key}>
        <div className={styles.row}>
          <Input aria-label={t('orchestration.step', { number: i + 1 })} maxLength={40} value={node.label}
            onChange={e => changeNode(i, { label: e.target.value, title: e.target.value })} />
          <Select ariaLabel={t('orchestration.role')} value={node.role} disabled={locked}
            appearance="unstyled" className={styles.select} onChange={role => changeNode(i, { role: role as Node['role'] })}
            options={(['develop', 'test', 'other'] as const).map(value => ({ value, label: t(`orchestration.${value}`) }))} />
          <Engine node={node} disabled={locked} update={workerBackend => changeNode(i, { workerBackend })} />
          {!locked && nodes.length > 2 && <Button variant="plain" aria-label={t('orchestration.removeStep')}
            onClick={() => change({ nodes: nodes.filter(row => row !== node).map(row => ({ ...row, dependencies: row.dependencies.filter(key => key !== node.key) })),
              decisions: decisions.filter(row => !row.targets.includes(node.key) && !row.options.some(opt => opt.sourceKey === node.key)) })}><Trash2 size={12} /></Button>}
        </div>
        <Textarea rows={2} aria-label={t('orchestration.goal')} placeholder={t('orchestration.goal')} maxLength={20000} value={node.goal} onChange={e => changeNode(i, { goal: e.target.value })} />
        {parents.length > 0 && <div className={styles.checks}><small>{t('orchestration.deps')}</small>{parents.map(parent =>
          <label key={parent.key}><SettingsCheckbox disabled={locked} checked={node.dependencies.includes(parent.key)}
            onChange={() => changeNode(i, { dependencies: toggle(node.dependencies, parent.key) })} />{parent.label}</label>)}</div>}
      </section>
    })}
    {!locked && nodes.length < 8 && <Button variant="plain" onClick={() => {
      const label = t('orchestration.step', { number: nodes.length + 1 })
      change({ nodes: [...nodes, { key: crypto.randomUUID(), label, title: label, role: 'other', dependencies: [nodes[nodes.length - 1].key], goal: '' }] })
    }}><Plus size={13} />{t('orchestration.addStep')}</Button>}
    {!locked && decisions.map(gate => <DecisionFields key={gate.key} gate={gate} nodes={nodes}
      remove={() => change({ decisions: decisions.filter(row => row !== gate) })}
      update={next => change({ decisions: decisions.map(row => row === gate ? next : row) })} />)}
    {!locked && target && decisions.length < 8 && <Button variant="plain" onClick={() =>
      change({ decisions: [...decisions, defaultGate(t, target)] })}><UserRound size={13} />{t('orchestration.addDecision')}</Button>}
  </div>
}

function Sources({ id, value, change, locked }: { id: string; value: string; change(text: string): void; locked: boolean }) {
  const { t } = useTranslation('janus')
  const [query, setQuery] = useState(''), [terms, setTerms] = useState<string>()
  const [results, setResults] = useState<Array<{ ref: string; title: string }>>()
  const [error, setError] = useState('')
  useEffect(() => {
    if (terms === undefined) return
    let active = true
    setResults(undefined)
    setError('')
    void window.electron.superAgent!.projectWorkflowTopics(id, terms).then(rows => {
      if (active) setResults(rows)
    }).catch(err => { if (active) setError(String(err)) })
    return () => { active = false }
  }, [id, terms])
  return <div className={styles.sources}>
    <Textarea aria-label={t('orchestration.weave')} disabled={locked} placeholder={t('orchestration.weaveHint')} rows={2} value={value} onChange={e => change(e.target.value)} />
    {!locked && <div className={styles.row}>
      <Input type="search" aria-label={t('orchestration.weaveSearch')} placeholder={t('orchestration.weaveSearch')} value={query} maxLength={160}
        onChange={e => { setQuery(e.target.value); setTerms(undefined); setResults(undefined); setError('') }}
        onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); setTerms(query) } }} />
      <Button variant="plain" aria-label={t('orchestration.weaveSearch')} onClick={() => setTerms(query)}><Search size={14} /></Button>
    </div>}
    {error && <small role="alert">{error}</small>}
    {terms !== undefined && !results && !error && <small role="status">{t('projectWorkflow.loading')}</small>}
    {results && !results.length && <small>{t('orchestration.noSources')}</small>}
    {results?.map(row => <Button key={row.ref} variant="plain" aria-pressed={parseReferences(value).includes(row.ref)}
      onClick={() => change(toggle(parseReferences(value), row.ref).join(' '))}>{row.title} · {row.ref}</Button>)}
  </div>
}

export type EditorDraft = { key: string; original: string; proposals?: WorkflowForm; form: WorkflowForm; references: string; weave: boolean; eventId: string }

export function WorkflowEditor({ workspaceId, draft, update, back, discard, saved }: {
  workspaceId: string; draft: EditorDraft; update(value: EditorDraft): void; back(): void; discard(): void; saved(definition: ProjectWorkflowDefinition): void
}) {
  const { t } = useTranslation('janus')
  const { form, references, weave, eventId } = draft
  const [confirm, setConfirm] = useState(false)
  const dirty = draft.original !== JSON.stringify({ form, references, weave })
  const leave = () => { if (!saving) (dirty ? back : discard)() }
  const [error, setError] = useState(''), [saving, setSaving] = useState(false)
  const change = (patch: Partial<WorkflowForm>, sources?: Partial<Pick<EditorDraft, 'references' | 'weave' | 'proposals'>>) => {
    if (saving) return
    update({ ...draft, ...sources, form: { ...form, ...patch }, eventId: crypto.randomUUID() })
    setError('')
  }
  const changeNode = (index: number, patch: Partial<Node>) =>
    change({ nodes: form.nodes.map((row, i) => i === index ? { ...row, ...patch } : row) })
  const locked = !!form.sourceWorkflowId, simple = simpleLayout(form)
  const save = async () => {
    if (saving) return
    const rules = { ...form, weaveRefs: weave ? parseReferences(references) : [] }
    const invalid = validateForm(rules, weave)
    if (invalid) { setError(t(`orchestration.${invalid}`)); return }
    const { version, ...body } = rules
    setSaving(true)
    try {
      const definition = await window.electron.superAgent!.saveProjectWorkflow({ ...body, workspaceId, expectedVersion: version, eventId })
      saved(definition)
    } catch (err) {
      setError(/changed|deleted/i.test(String(err)) ? t('orchestration.missing') : String(err))
    } finally { setSaving(false) }
  }
  const heading = form.id ? t('orchestration.editTitle') : locked ? t('orchestration.saveRun') : t('orchestration.add')
  return <div className={styles.editor} data-workflow-editor="" onKeyDown={event => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing ||
      event.currentTarget.querySelector('[aria-haspopup][aria-expanded="true"]')) return
    event.preventDefault()
    event.stopPropagation()
    if (confirm) setConfirm(false)
    else leave()
  }}>
    <header className={styles.row}>
      <Button variant="plain" disabled={saving} aria-label={t('orchestration.back')} onClick={leave}><ChevronLeft size={15} /></Button>
      <strong>{heading}</strong>{form.version && <small>v{form.version}</small>}<span />
      <Button variant="plain" disabled={saving} onClick={() => dirty ? setConfirm(true) : discard()}>{t('orchestration.discardEdit')}</Button>
      <Button variant="primary" data-workflow-save="" className={styles.primary} disabled={saving} onClick={() => void save()}>
        {form.version ? t('orchestration.revise', { version: form.version + 1 }) : t('orchestration.save')}</Button>
    </header>
    {confirm && <div className={styles.confirm} role="alertdialog" aria-label={t('orchestration.discardQuestion')}>
      {t('orchestration.discardQuestion')}
      <Button variant="plain" autoFocus onClick={() => setConfirm(false)}>{t('orchestration.resumeEdit')}</Button>
      <Button variant="plain" data-workflow-discard="" onClick={discard}>{t('orchestration.discardEdit')}</Button>
    </div>}
    {error && <p role="alert" className={styles.error}>{error}</p>}
    <ScrollArea className={styles.scroll}>
      <div className={styles.columns}>
        <div className={styles.form}>
          <label>{t('orchestration.name')}<Input autoFocus maxLength={160} placeholder={t('orchestration.nameHint')} value={form.name} onChange={e => change({ name: e.target.value })} /></label>
          <div className={styles.row}>{t('orchestration.description')}<span />
            {simple && <Button variant="plain" title={t('orchestration.parseHint')} onClick={() => {
              const updated = applyDescription(t, form)
              if (updated) change(updated)
              else setError(t('orchestration.cannotParse'))
            }}>{t('orchestration.parse')}<ArrowRight size={12} /></Button>}
          </div>
          <Textarea rows={3} maxLength={2000} aria-label={t('orchestration.description')} value={form.description ?? ''} placeholder={t('orchestration.descriptionHint')}
            onChange={e => change({ description: e.target.value })} />
          {simple && <>
            <div className={styles.engines}>
              {t('orchestration.develop')}<Engine node={form.nodes.at(-2)!} update={workerBackend => changeNode(form.nodes.length - 2, { workerBackend })} />
              <ArrowRight size={14} />
              {t('orchestration.test')}<Engine node={form.nodes.at(-1)!} update={workerBackend => changeNode(form.nodes.length - 1, { workerBackend })} />
            </div>
            <label className={styles.toggle}><UserRound size={13} />{t('orchestration.optionToggle')}
              <SettingsCheckbox role="switch" checked={!!form.decisions?.length} onChange={e => {
              const enabled = e.target.checked
              change(withProposals(t, form, enabled, draft.proposals), { proposals: enabled ? undefined : form })
            }} /></label>
          </>}
          <label className={styles.toggle}><RotateCcw size={13} />{t('orchestration.repairToggle')}
            <SettingsCheckbox role="switch" disabled={locked} checked={!!form.maxRepairRounds} onChange={e => change({ maxRepairRounds: Number(e.target.checked) })} /></label>
          <label className={styles.toggle}><GitBranch size={13} />{t('orchestration.weaveToggle')}
            <SettingsCheckbox role="switch" checked={weave} disabled={locked} onChange={e => change({}, { weave: e.target.checked, references })} /></label>
          {weave && <Sources id={workspaceId} value={references} change={value => change({}, { weave, references: value })} locked={locked} />}
          <details open={locked || !simple || undefined} className={styles.steps}>
            <summary>{t('orchestration.details')}</summary><Steps form={form} change={change} changeNode={changeNode} />
          </details>
        </div>
        <div className={styles.preview}>
          <div>{t('orchestration.preview')}</div>
          <div><WorkflowPreview nodes={form.nodes} decisions={form.decisions} /></div>
          <small>{t(locked ? 'orchestration.sourceHint' : form.version ? 'orchestration.versionHint' : 'orchestration.saveHint')}</small>
        </div>
      </div>
    </ScrollArea>
  </div>
}
