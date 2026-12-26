// weave:workbench-skills-mcp
import { isExternalWorkspaceRuntime } from '../../../shared/workspace-runtime'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { BookOpen, Check, ChevronDown, ChevronRight, CircleCheck, Ellipsis, FileCode2, FolderOpen, Folder, Globe, ListFilter, Plug, Puzzle, ShieldCheck, SlidersHorizontal, SquareTerminal, UserRound, Plus, RefreshCw, Search, Server, Trash2, Undo2, X } from 'lucide-react'
import { ScrollArea, Button, Input, InputGroup, SettingsCheckbox, Textarea, SettingsFooter } from '@janusx/ui'
import { useI18n } from '@/i18n/useI18n'
import { useWorkspaceStore } from '@/stores/workspace'
import { Select } from './ui/Select'
import { ActionMenu } from './ui/ActionMenu'
import { usePluginSnapshot } from '@/extensions/plugin-snapshot'
import { PluginIcon } from './plugins/PluginIcon'
import { allowsIntegration, changeIntegrationMode, integrationRestricted, INTEGRATION_MODES, type IntegrationRule, LOCAL_INTEGRATION_CLIENTS, type LocalIntegrationClient, type LocalIntegrationKind, type LocalIntegrationCatalog, type LocalIntegrationDocument, type LocalIntegrationQuery, type LocalIntegrationProbe, type LocalIntegrationSource } from '../../../shared/local-integrations'
import { EXTERNAL_CLI_TOOL_ICONS } from '@/lib/cli-tool-icons'
import type { LocalIntegrationRemoval, LocalIntegrationRemovalResult } from '../../../shared/local-integrations'
import styles from './LocalIntegrationsPanel.module.css'

const clientNames: Record<LocalIntegrationClient, string> = { codex: 'Codex', claude: 'Claude Code', opencode: 'OpenCode', janus: 'Janus', agy: 'Antigravity' }
const EMPTY: LocalIntegrationCatalog = { entries: [], sources: [], scannedAt: '', limited: false }
const api = () => { if (!window.electron?.localIntegrations) throw new Error('local-only'); return window.electron.localIntegrations }

export function LocalIntegrationsPanel({ initialWorkspaceId, onManagePlugins }: { initialWorkspaceId?: string; onManagePlugins: () => void }) {
  const { t } = useI18n('integrations')
  const workspaces = useWorkspaceStore(state => state.workspaces)
  const plugins = usePluginSnapshot(state => state.plugins)
  const pluginNames = useMemo(() => new Map(plugins.map(({ manifest }) => [manifest.id, manifest.name])), [plugins])
  const [scope, setScope] = useState(initialWorkspaceId ? `workspace:${initialWorkspaceId}` : 'user')
  const [client, setClient] = useState<LocalIntegrationClient>(initialWorkspaceId ? 'janus' : 'codex')
  const [kind, setKind] = useState<LocalIntegrationKind>('skill')
  const [search, setSearch] = useState('')
  const [catalog, setCatalog] = useState<LocalIntegrationCatalog>(EMPTY)
  const [filter, setFilter] = useState('all')
  const [draft, setDraft] = useState<IntegrationRule | null>(null)
  const [applied, setApplied] = useState(false)
  const [ruleError, setRuleError] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<string | null>(null)
  const [document, setDocument] = useState<LocalIntegrationDocument | null>(null)
  const [reading, setReading] = useState(false)
  const [editor, setEditor] = useState<{ source: LocalIntegrationSource; entryId?: string; revision: string; name: string; content: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [probes, setProbes] = useState<Record<string, LocalIntegrationProbe & { revision: string }>>({})
  const lastProbe = document && probes[document.entry.id]
  const probe = lastProbe && lastProbe.revision === document?.revision ? lastProbe : null
  const [probing, setProbing] = useState(false)
  const [removal, setRemoval] = useState<LocalIntegrationRemoval | null>(null)
  const [removing, setRemoving] = useState(false)
  const [removed, setRemoved] = useState<LocalIntegrationRemovalResult | null>(null)
  const panelRef = useRef<HTMLElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const generation = useRef(0)
  const selectionGeneration = useRef(0)
  const query = useMemo<LocalIntegrationQuery>(() => ({ client, scope: scope === 'user' ? 'user' : 'workspace', ...(scope.startsWith('workspace:') ? { workspaceId: scope.slice(10) } : {}) }), [client, scope])
  const failure = useCallback((cause: unknown) => {
    const message = cause instanceof Error ? cause.message : String(cause)
    const codes = ['invalid-config', 'invalid-server', 'invalid-skill', 'invalid-name', 'changed', 'read-only', 'read-failed', 'entry-missing', 'already-exists', 'workspace-unavailable', 'local-only', 'toml-layout', 'missing-env', 'probe-busy', 'file-limit', 'encoding', 'invalid-request', 'unsafe-delete', 'delete-limit', 'delete-expired', 'trash-unavailable', 'backup-failed']
    const code = codes.find(code => message.includes(code)) ?? 'unknown'
    return t(`errors.${code}`)
  }, [t])
  const refresh = useCallback(async () => {
    const current = ++generation.current
    selectionGeneration.current++; setReading(false)
    setRemoved(null); setRemoval(null); setApplied(false); setFilter('all'); setLoading(true); setError(''); setDocument(null); setSelected(null); setProbes({})
    try {
      const data = await api().scan(query)
      if (current === generation.current) setCatalog(data)
    } catch (cause) { if (current === generation.current) { setCatalog(EMPTY); setError(failure(cause)) } }
    finally { if (current === generation.current) setLoading(false) }
  }, [query, failure])
  const invalidate = useCallback(() => { generation.current++; selectionGeneration.current++ }, [])
  useEffect(() => { setEditor(null); setSaved(false); setDraft(null); setRuleError(''); setSearch(''); void refresh(); return invalidate }, [refresh, invalidate])
  const all = catalog.entries.filter(entry => entry.kind === kind)
  const policy = !loading && client === 'janus' && query.scope === 'workspace' ? catalog.policy : undefined
  const current = policy?.[kind]
  const rule = draft ?? current
  const status = (entry: typeof all[number]) => {
    if (integrationRestricted(entry)) return 'restricted'
    if (rule) return allowsIntegration(rule, entry.id) ? 'allowed' : 'excluded'
    return entry.inherited ? 'inherited' : entry.scope
  }
  const term = search.trim().toLowerCase()
  const filtering = !!term || filter !== 'all'
  const entries = all.filter(entry => (filter === 'all' || filter === status(entry))
    && [entry.name, entry.description, entry.path, entry.pluginId, entry.pluginId && pluginNames.get(entry.pluginId)].join(' ').toLowerCase().includes(term))
  const allowed = all.filter(entry => status(entry) === 'allowed').length
  const restricted = all.filter(integrationRestricted).length
  const changes = current && draft ? all.filter(entry => !integrationRestricted(entry) && allowsIntegration(current, entry.id) !== allowsIntegration(draft, entry.id)) : []
  const filters = [...new Set<string>([...all.map(status), ...(filter === 'all' ? [] : [filter])])]
  const sources = catalog.sources.filter(source => source.kind === kind)
  const revisions = new Map(sources.map(source => [source.id, source.revision]))
  const addSources = sources.filter(source => source.writable && (query.scope === 'user' ? source.scope === 'user' : source.scope === 'workspace' || source.scope === 'private')).sort((a, b) => Number(b.exists) - Number(a.exists))
  const locked = Boolean(editor || saving || probing || removal || removing)
  const blocked = locked || Boolean(draft)
  const cannotChange = locked || catalog.limited || sources.some(source => source.issue)
  const closeDetails = useCallback(() => {
    selectionGeneration.current++
    setReading(false); setSelected(null); setDocument(null); setEditor(null); setError(''); setSaved(false)
  }, [])
  const updateRule = (next: IntegrationRule) => {
    if (selected && (filter === 'allowed' || filter === 'excluded') && allowsIntegration(next, selected) !== (filter === 'allowed')) closeDetails()
    setRuleError(''); setApplied(false); setSaved(false); setRemoved(null)
    setDraft(current && current.mode === next.mode && current.ids.length === next.ids.length && current.ids.every(id => next.ids.includes(id)) ? null : next)
  }
  const editable = entries.filter(entry => !integrationRestricted(entry))
  const setAllowed = (targets: typeof entries, enabled: boolean) => {
    if (!rule) return
    const mode = rule.mode === 'inherit' ? 'exclude' : rule.mode
    const ids = new Set(rule.ids)
    for (const entry of targets) {
      if (enabled === (mode === 'only')) ids.add(entry.id)
      else ids.delete(entry.id)
    }
    const undo = current?.mode === 'inherit' && mode === 'exclude' && !ids.size
    updateRule({ mode: undo ? 'inherit' : mode, ids: [...ids] })
  }
  const applyRule = async () => {
    if (!draft || !policy) return
    setSaving(true); setRuleError('')
    try {
      const updated = await api().setRule({ query, kind, rule: draft, expectedRevision: policy.revision })
      setCatalog(previous => ({ ...previous, policy: updated }))
      setDraft(null); setApplied(true)
    } catch (cause) { setRuleError(failure(cause)) }
    finally { setSaving(false) }
  }
  const choose = async (id: string) => {
    if (selected === id) { closeDetails(); return }
    const current = ++selectionGeneration.current
    setSelected(id); setDocument(null); setReading(true); setError(''); setSaved(false); setApplied(false)
    try { const data = await api().read(query, id); if (current === selectionGeneration.current) setDocument(data) }
    catch (cause) { if (current === selectionGeneration.current) setError(failure(cause)) }
    finally { if (current === selectionGeneration.current) setReading(false) }
  }
  const add = () => {
    const source = addSources[0]
    if (!source) return
    selectionGeneration.current++; setReading(false)
    setSelected(null); setDocument(null); setError(''); setSaved(false)
    setEditor({ source, name: '', revision: source.revision, content: kind === 'skill' ? `---\nname: my-skill\ndescription: ${t('skillExampleDescription')}\n---\n\n${t('skillExampleBody')}\n` : JSON.stringify(client === 'opencode' ? { type: 'local', command: ['node', '/path/to/server.js'], enabled: true } : { command: 'node', args: ['/path/to/server.js'] }, null, 2) })
  }
  const save = async () => {
    if (!editor) return
    setSaving(true); setError('')
    try {
      const data = await api().save({ query, sourceId: editor.source.id, entryId: editor.entryId, name: editor.name, content: editor.content, expectedRevision: editor.revision })
      setEditor(null); setSearch(''); await refresh(); setSelected(data.entry.id); setDocument(data); setSaved(true)
    } catch (cause) { setError(failure(cause)) }
    finally { setSaving(false) }
  }
  const test = async () => {
    if (!document) return
    setProbing(true); setError(''); setApplied(false); setSaved(false)
    try {
      const result = await api().probe(query, document.entry.id, document.revision)
      setProbes(previous => ({ ...previous, [document.entry.id]: { ...result, revision: document.revision } }))
    }
    catch (cause) { setError(failure(cause)) }
    finally { setProbing(false) }
  }
  const prepareRemoval = async () => {
    if (!document) return
    setRemoving(true); setError(''); setRemoved(null)
    try { setRemoval(await api().prepareRemoval(query, document.entry.id, document.revision)) }
    catch (cause) { setError(failure(cause)) }
    finally { setRemoving(false) }
  }
  const confirmRemoval = async () => {
    if (!removal) return
    setRemoving(true); setError('')
    try {
      const result = await api().remove(removal.token)
      setRemoval(null); await refresh(); setRemoved(result)
    } catch (cause) { setRemoval(null); setError(failure(cause)) }
    finally { setRemoving(false) }
  }
  const editSource = () => {
    if (!document) return
    const { entry, revision, content } = document
    const source = sources.find(item => item.id === entry.sourceId)
    if (!source) { setError(t('errors.entry-missing')); return }
    const name = entry.kind === 'skill' ? entry.path.split(/[/\\]/).at(-2)! : entry.name
    setEditor({ source, entryId: entry.id, name, content, revision })
    setSaved(false)
  }
  useLayoutEffect(() => {
    panelRef.current?.closest('[data-jx-settings-scroll]')?.scrollTo({ top: 0 })
  }, [kind, term, filter, query])
  useLayoutEffect(() => {
    if (selected && document && !editor) {
      panelRef.current?.querySelector<HTMLElement>('[data-resource][aria-expanded=true]')?.scrollIntoView({ block: 'nearest' })
    }
  }, [document, selected, editor])
  const clearFilters = () => {
    setSearch(''); setFilter('all'); searchRef.current?.focus()
  }
  const changeKind = (value: LocalIntegrationKind) => {
    if (value === kind || blocked) return
    closeDetails()
    setKind(value); setSearch(''); setFilter('all'); setApplied(false); setRemoved(null)
  }
  // Names and paths are local to this pane. Don't take shortcuts from editors or nested pickers.
  useEffect(() => {
    const panel = panelRef.current
    if (!panel) return
    const settings = panel.closest('[data-workbench-settings]') ?? panel
    const keydown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey || !panel.checkVisibility() || panel.closest('[inert]')) return
      const target = event.target
      if (!(target instanceof HTMLElement) || (!settings.contains(target) && target !== window.document.body)) return
      if (target.closest('[role="dialog"], [role="listbox"], [role="menu"]') || panel.querySelector('[aria-haspopup][aria-expanded="true"]')) return
      if (event.key === 'Escape') {
        if (locked || (draft && !selected && !filtering)) {
          // Keep an unsaved draft visible until the user applies or cancels it.
          event.preventDefault()
          if (removal && !removing) setRemoval(null)
          return
        }
        if (selected) {
          event.preventDefault()
          panel.querySelector<HTMLButtonElement>('[data-resource][aria-expanded=true]')?.focus()
          closeDetails()
        } else if (filtering) {
          event.preventDefault()
          setSearch(''); setFilter('all'); searchRef.current?.focus()
        }
        return
      }
      if (locked || target.isContentEditable || (target !== searchRef.current && target.matches('input:not([type=checkbox]), textarea, select'))) return
      if ((event.key === '/' && target !== searchRef.current && !event.metaKey && !event.ctrlKey) || (event.key === 'f' && (event.metaKey || event.ctrlKey))) {
        event.preventDefault()
        searchRef.current?.select()
      }
    }
    window.document.addEventListener('keydown', keydown)
    return () => window.document.removeEventListener('keydown', keydown)
  }, [locked, draft, selected, filtering, removal, removing, closeDetails])
  const sourceName = (entry: typeof all[number]) => entry.state === 'duplicate'
    ? entry.pluginId ? entry.id.slice('plugin:'.length) : entry.path
    : entry.pluginId ? pluginNames.get(entry.pluginId) ?? entry.pluginId : t(`origin.${entry.scope}`)
  const clientIcon = (id: LocalIntegrationClient) => <img className={styles.clientIcon} data-client={id} src={EXTERNAL_CLI_TOOL_ICONS[id]} width={18} height={18} alt="" />
  const detail = (selected || editor) && <aside className={styles.detail} aria-label={t('details')}>
    {editor && <h3>{t(editor.entryId ? 'edit' : kind === 'skill' ? 'addSkill' : 'addMcp')}</h3>}
    {error && <p className={styles.error} role="alert">{error}</p>}
    {reading && !editor ? <p className={styles.caption}>{t('loading')}</p> : editor ? <form onSubmit={event => { event.preventDefault(); void save() }} className={styles.editor}>
      {!editor.entryId && <label>{t('saveTo')}<Select ariaLabel={t('saveTo')} value={editor.source.id} disabled={saving} onChange={value => { const source = addSources.find(item => item.id === value)!; setEditor({ ...editor, source, revision: source.revision }) }} options={addSources.map(source => ({ value: source.id, label: `${t(`origin.${source.scope}`)} · ${source.path}` }))} /></label>}
      {editor.entryId && document?.entry.inherited && <p className={styles.warning}>{t('sharedEdit')}</p>}
      <label>{t('name')}<Input autoFocus={!editor.entryId} value={editor.name} disabled={saving || Boolean(editor.entryId)} placeholder={kind === 'skill' ? 'my-skill' : 'my-server'} onChange={event => {
        const name = event.target.value
        setEditor({ ...editor, name, content: !editor.entryId && kind === 'skill' ? editor.content.replace(/(^---\r?\nname:\s*)[^\r\n]*/, `$1${name}`) : editor.content })
      }} /></label>
      <label>{t(kind === 'skill' ? 'skillContent' : 'mcpContent')}<Textarea autoFocus={Boolean(editor.entryId)} value={editor.content} onChange={event => setEditor({ ...editor, content: event.target.value })} spellCheck={false} disabled={saving} rows={14} /></label>
      <p className={styles.path}>{editor.entryId ? document?.entry.path : editor.source.path}</p>
      <p className={styles.caption}>{t(kind === 'skill' ? 'skillEditHint' : 'mcpEditHint')}</p>
      <div className={styles.actions}><Button variant="ghost" disabled={saving} onClick={() => { setEditor(null); setError('') }}>{t('cancel')}</Button><Button variant="primary" type="submit" disabled={saving || !editor.name.trim() || !editor.content.trim()}>{t(saving ? 'saving' : 'save')}</Button></div>
    </form> : document && <>
      <div className={styles.detailTop}>
        <div className={styles.meta}>
          {rule && <span>{t(`state.${document.entry.state}`)}</span>}
          <Button variant="plain" className={styles.pathLink} aria-label={t('reveal')} title={t('reveal')} disabled={locked}
            onClick={() => void api().reveal(query, document.entry.id).catch(cause => setError(failure(cause)))}>
            <FolderOpen size={14} /><code className={styles.path}>{document.entry.path}</code>
          </Button>
        </div>
        <div className={styles.tools}>
          {document.entry.pluginId && <Button variant="ghost" size="small" disabled={blocked} onClick={onManagePlugins}>{t('managePlugins')}</Button>}
          {!rule && !document.entry.pluginId && <>
            <Button size="small" variant="ghost" disabled={!document.entry.writable || blocked} onClick={editSource}><FileCode2 size={14} />{t('edit')}</Button>
            <Button size="small" className={styles.delete} variant="ghost" disabled={!document.entry.writable || blocked} onClick={() => void prepareRemoval()}><Trash2 size={14} />{t('delete')}</Button>
          </>}
          <Button variant="ghost" size="icon" disabled={locked} aria-label={t('closeDetails')} onClick={closeDetails}><X size={15} /></Button>
        </div>
      </div>
      {rule && <p className={styles.notice}>{t(integrationRestricted(document.entry) ? 'rule.restricted' : allowsIntegration(rule, document.entry.id) ? 'rule.permitted' : 'rule.denied')}</p>}
      {!rule && document.entry.inherited && !document.entry.pluginId && <p className={styles.warning}>{t('sharedEdit')}</p>}
      {document.entry.issue && <p className={styles.error}>{failure(new Error(document.entry.issue))}</p>}
      {document.entry.state === 'duplicate' && <p className={styles.notice}>{t('duplicateHint')}</p>}
      {removal && <div className={styles.removal} role="group" aria-label={t('confirmDelete')}>
        <strong>{t('confirmDelete')} · {removal.entry.name}</strong>
        <p>{t(removal.method === 'trash' ? 'deleteSkillHint' : 'deleteMcpHint', { count: removal.fileCount })}</p>
        <p>{t(`origin.${removal.entry.scope}`)} · {clientNames[client]}</p>
        <p className={styles.path}>{removal.targetPath}</p>
        {removal.entry.scope === 'user' && <p>{t('deleteSharedHint')}</p>}
        <div className={styles.actions}><Button variant="ghost" disabled={removing} onClick={() => setRemoval(null)}>{t('cancel')}</Button><Button variant="danger" disabled={removing} onClick={() => void confirmRemoval()}>{t(removing ? 'deleting' : 'confirmDelete')}</Button></div>
      </div>}
      {kind === 'skill' ? <ScrollArea as="pre" className={styles.content}>{document.content}</ScrollArea> : <>
        <div className={styles.probe}>
          <Button disabled={locked || integrationRestricted(document.entry)} onClick={() => void test()}>{probing ? <RefreshCw size={14} className={styles.spinning} /> : <Plug size={15} />}{t(probing ? 'probing' : 'probe')}</Button>
          <p className={styles.caption}>{t('probeHint')}</p>
        </div>
        {probe && <div className={styles.probeResult} data-state={probe.state} role="status"><strong>{t(`probeState.${probe.state}`)}</strong><span>{new Date(probe.checkedAt).toLocaleTimeString()} · {probe.durationMs} ms{probe.tools !== undefined ? ` · ${t('toolCount', { count: probe.tools })}` : ''}</span>{probe.issue && <p>{t(`errors.${probe.issue}`, { defaultValue: t('errors.probe-failed') })}</p>}</div>}
        <details className={styles.raw}><summary>{t('configuration')}</summary><ScrollArea as="pre" className={styles.content}>{document.content}</ScrollArea></details>
      </>}
    </>}
  </aside>
  return <section ref={panelRef} className={styles.panel} data-jx-settings-layout="wide" aria-label={t('title')}>
    <div className={styles.controls}>
      <div className={styles.context}>
        <div className={styles.location}>
          <Select appearance="inline" showValueTitle ariaLabel={t('scope')} value={scope} onChange={setScope} disabled={blocked}
            prefix={scope === 'user' ? <UserRound size={15} /> : <Folder size={15} />}
            options={[{ value: 'user', label: t('userScope') }, ...workspaces.filter(workspace => !isExternalWorkspaceRuntime(workspace.runtime)).map(workspace => ({ value: `workspace:${workspace.id}`, label: workspace.name }))]} />
          <span aria-hidden="true">/</span>
          <Select appearance="inline" showValueTitle value={client} onChange={value => setClient(value as LocalIntegrationClient)} disabled={blocked} ariaLabel={t('client')} prefix={clientIcon(client)} options={LOCAL_INTEGRATION_CLIENTS.map(value => ({ value, label: clientNames[value], icon: clientIcon(value) }))} />
        </div>
        <div className={styles.tools}>
          <Button variant="ghost" size="icon" disabled={loading || blocked} aria-label={t('refresh')} title={t('refresh')} onClick={() => void refresh()}><RefreshCw size={15} className={loading ? styles.spinning : undefined} /></Button>
          {client === 'janus' && kind === 'skill' ? <Button size="small" disabled={blocked} onClick={onManagePlugins}><Puzzle size={14} />{t('managePlugins')}</Button>
            : client === 'janus' && query.scope === 'workspace' ? <Button size="small" disabled={blocked} onClick={() => setScope('user')}><UserRound size={14} />{t('manageGlobal')}</Button>
            : <Button size="small" variant="primary" disabled={loading || blocked || !addSources.length} onClick={add}><Plus size={15} />{t(kind === 'skill' ? 'addSkill' : 'addMcp')}</Button>}
        </div>
      </div>
      <div className={styles.nav}>
        <div className={styles.tabs} role="tablist" aria-label={t('type')} onKeyDown={event => {
          if (blocked || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return
          event.preventDefault()
          event.currentTarget.querySelector<HTMLButtonElement>('[aria-selected=false]')?.focus()
          changeKind(kind === 'skill' ? 'mcp' : 'skill')
        }}>
          {(['skill', 'mcp'] as const).map(value => <Button key={value} variant="plain" role="tab" aria-selected={kind === value}
            tabIndex={kind === value ? 0 : -1} disabled={blocked} onClick={() => changeKind(value)}>
            {value === 'skill' ? 'Skills' : 'MCP'}<span>{catalog.entries.filter(entry => entry.kind === value).length}</span>
          </Button>)}
        </div>
        <div className={styles.toolbar}>
          <InputGroup className={styles.search}>
            <Search size={15} />
            <Input ref={searchRef} value={search} onChange={event => { setSearch(event.target.value); if (selected) closeDetails() }}
              placeholder={t('searchShort')} aria-label={t('search')} aria-keyshortcuts="/ Control+f Meta+f" disabled={locked}
              onKeyDown={event => {
                if (event.nativeEvent.isComposing || !entries.length || !['ArrowDown', 'Enter'].includes(event.key)) return
                event.preventDefault()
                panelRef.current?.querySelector<HTMLButtonElement>('[data-resource]')?.focus()
                if (event.key === 'Enter') void choose(entries[0].id)
              }} />
            {search ? <Button variant="ghost" size="icon" disabled={locked} aria-label={t('clearSearch')} onClick={() => { setSearch(''); searchRef.current?.focus() }}><X size={14} /></Button> : <kbd>/</kbd>}
          </InputGroup>
          {filters.length > 0 && <Select appearance="inline" className={styles.filter} prefix={<ListFilter size={15} />} ariaLabel={t('filter')} value={filter} disabled={locked}
            onChange={value => { setFilter(value); if (selected) closeDetails() }} options={['all', ...filters].map(value => ({ value, label: t(`filters.${value}`) }))} />}
        </div>
      </div>
      {rule ? <div className={styles.summary}>
        <span aria-live="polite">{filtering ? t('matches', { count: entries.length, total: all.length }) : t('rule.count', { allowed, excluded: all.length - allowed - restricted, restricted })}</span>
        <div className={styles.tools}>
          <ActionMenu label={t('rule.title')} triggerClassName={styles.menuTrigger}
            icon={<><SlidersHorizontal size={14} />{t(`rule.mode.${rule.mode}`)}<ChevronDown size={13} /></>}>
            <div className={styles.menuLabel}>{t('rule.title')}</div>
            {INTEGRATION_MODES.map(mode => <Button variant="plain" key={mode} disabled={cannotChange} aria-pressed={rule.mode === mode}
              aria-label={t(`rule.mode.${mode}`)} onClick={() => { updateRule(changeIntegrationMode(rule, mode, all)); setFilter('all') }}>
              <span className={styles.choice}>{t(`rule.mode.${mode}`)}<small>{t(`rule.hint.${mode}`)}</small></span>
              {rule.mode === mode && <Check size={15} />}
            </Button>)}
            <div className={styles.menuLabel}>{t('rule.scope')}</div>
          </ActionMenu>
          {editable.length > 0 && <ActionMenu label={t('rule.bulk')} triggerClassName={styles.menuTrigger} icon={<Ellipsis size={18} />}>
            <div className={styles.menuLabel}>{t('rule.shown')}</div>
            <Button variant="plain" disabled={cannotChange || editable.every(entry => allowsIntegration(rule, entry.id))}
              onClick={() => setAllowed(editable, true)}>{t('rule.enableResults', { count: editable.length })}</Button>
            <Button variant="plain" disabled={cannotChange || editable.every(entry => !allowsIntegration(rule, entry.id))}
              onClick={() => setAllowed(editable, false)}>{t('rule.disableResults', { count: editable.length })}</Button>
          </ActionMenu>}
        </div>
      </div> : !loading && <div className={styles.hint}>
        <span>{filtering ? t('matches', { count: entries.length, total: all.length }) : t(client === 'janus' ? 'janusHint' : query.scope === 'user' ? 'userHint' : 'workspaceHint')}</span>
        {client !== 'janus' && query.scope === 'workspace' && <Button variant="plain" className={styles.menuTrigger} disabled={blocked} onClick={() => setClient('janus')}><ShieldCheck size={14} />{t('rule.janus')}</Button>}
      </div>}
    </div>
    {applied && <p className={styles.success} role="status"><CircleCheck size={14} />{t('rule.applied')}</p>}
    {(catalog.limited || sources.some(source => source.issue)) && <p className={styles.error}>{t(catalog.limited ? 'limited' : 'sourceError')}</p>}
    {error && !detail && <p className={styles.error} role="alert">{error}</p>}
    {removed && <div className={styles.success} role="status">{t(removed.method === 'trash' ? 'trashed' : 'removedMcp')}{removed.backupId && <Button variant="ghost" onClick={() => void api().revealBackup(removed.backupId!).catch(cause => setError(failure(cause)))}>{t('showBackup')}</Button>}</div>}
    {saved && <p className={styles.success} role="status"><CircleCheck size={14} />{t('saved')}</p>}
    {editor && !editor.entryId && <div className={styles.addPanel}>{detail}</div>}
    <div className={styles.list} aria-label={t('list')} aria-busy={loading} onKeyDown={event => {
      if (!(event.target instanceof HTMLButtonElement) || !event.target.hasAttribute('data-resource')) return
      const rows = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-resource]'))
      const i = rows.indexOf(event.target)
      const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
      if (!step) return
      event.preventDefault()
      rows[i + step]?.focus()
    }}>
      {loading ? <div className={styles.empty}>{t('scanning')}</div> : entries.length ? entries.map(entry => {
        const active = status(entry) === 'allowed'
        const checked = probes[entry.id]
        const lastCheck = checked && checked.revision === revisions.get(entry.sourceId) ? checked : undefined
        const expanded = selected === entry.id
        const label = !rule || integrationRestricted(entry) ? t(`state.${entry.state}`)
          : !active ? t('filters.excluded') : rule.mode === 'only' ? t('rule.selected')
            : entry.inherited ? t('inherited') : t('filters.allowed')
        const Icon = kind === 'skill' ? BookOpen : entry.transport === 'stdio' ? SquareTerminal : Globe
        return <div key={entry.id} className={styles.item} data-expanded={expanded}>
          <div className={styles.row}>
            <Button variant="plain" className={styles.entry} data-resource="" disabled={locked}
              aria-expanded={expanded} onClick={() => void choose(entry.id)}>
              <span className={styles.entryIcon}>
                {entry.pluginId ? <PluginIcon id={entry.pluginId} name={pluginNames.get(entry.pluginId) ?? entry.name} /> : <Icon size={18} strokeWidth={1.7} />}
              </span>
              <span className={styles.entryMain}>
                <span className={styles.identity}>
                  <strong role="heading" aria-level={3}>{entry.name}</strong>
                  <span className={styles.origin}>{sourceName(entry)}{entry.inherited && !rule ? ` · ${t('inherited')}` : ''}{entry.transport ? ` · ${entry.transport.toUpperCase()}` : ''}</span>
                </span>
                <span className={styles.description}>{entry.description || t('noDescription')}</span>
                {lastCheck && <small className={styles.lastCheck} data-state={lastCheck.state}>{t(`probeState.${lastCheck.state}`)} · {new Date(lastCheck.checkedAt).toLocaleTimeString()}</small>}
              </span>
              <span className={styles.state} data-state={entry.state}>{label}</span>
              <ChevronRight className={styles.chevron} size={15} />
            </Button>
            {rule && <SettingsCheckbox role="switch" aria-label={t('rule.allow', { name: entry.name, source: entry.pluginId ? sourceName(entry) : entry.path })} checked={active} disabled={cannotChange || integrationRestricted(entry)} onChange={event => setAllowed([entry], event.target.checked)} />}
          </div>
          {expanded && detail}
        </div>
      }) : <div className={styles.empty}>
        {filtering ? <Search size={23} /> : kind === 'skill' ? <BookOpen size={26} /> : <Server size={26} />}
        <strong>{t(filtering ? 'noMatch' : 'empty')}</strong>
        {filtering ? <Button disabled={locked} onClick={clearFilters}>{t('resetFilters')}</Button> : <p>{t('emptyHint')}</p>}
      </div>}
    </div>
    <details className={styles.sources}><summary>{t('scannedSources', { count: sources.length })}<span>{t('found', { count: all.length })}</span></summary>
      <p>{t('sourceHint')}</p>
      {sources.map(source => <div key={source.id}><code>{source.path}</code><span>{source.issue ? failure(new Error(source.issue)) : t(source.exists ? 'sourceExists' : 'sourceMissing')}</span></div>)}
    </details>
    {draft && <SettingsFooter className={styles.apply}>
      <div><strong>{t('rule.preview', { project: workspaces.find(item => item.id === query.workspaceId)?.name, kind: kind === 'skill' ? 'Skills' : 'MCP' })}</strong>
        {ruleError && <div role="alert" className={styles.error}>{ruleError}</div>}
        <div className={styles.changes}>{changes.length ? changes.map(item =>
          <Button key={item.id} variant="plain" disabled={cannotChange} data-added={allowsIntegration(draft, item.id)}
            aria-label={t('rule.undo', { name: item.state === 'duplicate' ? item.name + ' · ' + sourceName(item) : item.name })}
            onClick={() => setAllowed([item], !allowsIntegration(draft, item.id))}>
            <span>{allowsIntegration(draft, item.id) ? '+' : '−'} {item.name}{item.state === 'duplicate' && ' · ' + sourceName(item)}</span>
            <Undo2 size={13} />
          </Button>
        ) : t('rule.future')}</div>
      </div>
      <Button variant="ghost" disabled={saving} onClick={() => { setDraft(null); setRuleError(''); setFilter('all') }}>{t('cancel')}</Button>
      <Button variant="primary" disabled={cannotChange} onClick={() => void applyRule()}>{t(saving ? 'saving' : 'rule.apply')}</Button>
    </SettingsFooter>}
  </section>
}
