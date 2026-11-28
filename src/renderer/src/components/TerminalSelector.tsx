import { useEffect, useId, useRef, useState } from 'react'
import { create } from 'zustand'
import { Select } from '@janusx/ui'
import { ArrowUp, Folder, LoaderCircle, MessageSquare, Plus, SquareTerminal } from 'lucide-react'
import type { TerminalPreset } from '@/types'
import { useWorkspaceStore } from '@/stores/workspace'
import { useWorkbenchNavigation } from '@/stores/workbench-navigation'
import { useWorktreeStore } from '@/stores/worktree'
import { useShellProfilesStore } from '@/stores/shell-profiles'
import { useConversationPreferences } from '@/stores/conversation-preferences'
import { setConversationReferences, useConversationContext } from '@/stores/conversation-context'
import { activateWorkspaceScope, chooseAndCreateWorkspace } from '@/features/workspace/actions'
import { launchTerminalPreset, warmDefaultShellCache, warmShellProfilesCache, warmTerminalCreatePath } from '@/lib/terminal-launch'
import { executionCapability } from '@/lib/execution-capabilities'
import { useI18n } from '@/i18n/useI18n'
import { getTerminalPresetMeta } from '../../../shared/terminalLaunch'
import { listVisibleCliPresets, listVisibleShellEntries } from '../../../shared/shellProfiles'
import { activeConversationReferences, conversationPrompt, type ConversationReference } from '../../../shared/conversation-context'
import type { ConversationDisplayMode } from '../../../shared/conversation-display'
import { TerminalPresetIcon } from './ui/TerminalPresetIcon'
import { WorktreeSelect } from './WorktreeSelect'
import { TerminalInstallBadge } from './ui/TerminalInstallBadge'
import { ConversationContext } from './ConversationContext'
import { ConversationInput, type ConversationInputHandle } from './ConversationInput'
import { LearningButton } from './onboarding/LearningButton'
import { useSuperAgentEnabled } from '@/lib/superagent-plugin'
import { openSuperAgent } from '@/lib/superagent-navigation'
import { JanusIcon } from './ui/JanusIcon'
import styles from './TerminalSelector.module.css'

const EMPTY_REFS: ConversationReference[] = []
const useDrafts = create<{ text: Record<string, string> }>(() => ({ text: {} }))
function setText(key: string, text: string) {
  useDrafts.setState(state => {
    const next = { ...state.text }
    if (text) next[key] = text
    else delete next[key]
    return { text: next }
  })
}

export function TerminalSelector() {
  const { t } = useI18n()
  const headingId = useId()
  const workspaces = useWorkspaceStore(s => s.workspaces)
  const activeId = useWorkspaceStore(s => s.activeWorkspaceId)
  const workspace = workspaces.find(ws => ws.id === activeId)
  const cwd = useWorktreeStore(s => activeId ? s.activePaths[activeId] : undefined) ?? workspace?.path ?? ''
  const settings = useShellProfilesStore(s => s.settings)
  const initialView = useConversationPreferences(s => s.initialView)
  const superAgent = useSuperAgentEnabled()
  const [choice, setChoice] = useState('codex')
  const [modeChoice, setMode] = useState<ConversationDisplayMode>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [importing, setImporting] = useState(false)
  const [filesOpen, setFilesOpen] = useState(false)
  const locked = useRef(false)
  const inputRef = useRef<ConversationInputHandle>(null)
  const draftKey = 'launch:' + JSON.stringify([activeId, cwd])
  const draft = useDrafts(s => s.text[draftKey] ?? '')
  const references = useConversationContext(s => s.entries[draftKey] ?? EMPTY_REFS)
  const setDraft = (value: string) => setText(draftKey, value)
  const cli = listVisibleCliPresets(settings)
  const shells = listVisibleShellEntries(settings)
  const engineOptions = [
    ...cli.map(preset => ({ value: preset as string, label: getTerminalPresetMeta(preset).label, icon: <span className={styles.optionIcon}><TerminalPresetIcon preset={preset} /><TerminalInstallBadge preset={preset} compact inOption /></span> })),
    ...shells.map(entry => ({ value: 'shell:' + entry.id, label: entry.name, icon: <TerminalPresetIcon preset="shell" /> })),
    ...(superAgent ? [{ value: 'superagent', label: 'Janus SuperAgent', icon: <JanusIcon /> }] : []),
  ]
  const engine = engineOptions.find(option => option.value === choice) ?? engineOptions[0]
  const preset: TerminalPreset = engine && cli.some(item => item === engine.value) ? engine.value as TerminalPreset : 'shell'
  const supportsChat = executionCapability('conversation', preset, cwd).status === 'available'
  const mode = supportsChat ? modeChoice ?? initialView : 'terminal'

  useEffect(() => {
    warmDefaultShellCache()
    warmShellProfilesCache()
    void useShellProfilesStore.getState().load()
    warmTerminalCreatePath()
  }, [])
  useEffect(() => {
    if (workspace && !useWorktreeStore.getState().worktreesByWorkspace[workspace.id]) {
      void useWorktreeStore.getState().fetchWorktrees(workspace.id, workspace.path)
    }
  }, [workspace])
  useEffect(() => { setFilesOpen(false); setError('') }, [draftKey])

  async function selectProject(id: string) {
    try {
      if (id === 'add') {
        const added = await chooseAndCreateWorkspace()
        if (!added) return
        useWorkspaceStore.getState().addWorkspace(added)
        id = added.id
      }
      useWorkbenchNavigation.getState().navigate('compose')
      await activateWorkspaceScope(id)
    } catch (err) { setError(err instanceof Error ? err.message : String(err)) }
  }

  async function launch() {
    if (!workspace || !engine || locked.current || importing) return
    if (engine.value === 'superagent') {
      useWorkbenchNavigation.getState().navigate('workspace')
      openSuperAgent()
      return
    }
    locked.current = true
    setBusy(true)
    setError('')
    const navigation = useWorkbenchNavigation.getState()
    const terminalId = crypto.randomUUID()
    const attached = activeConversationReferences(draft, references)
    try {
      // A native launch pastes a draft. Enter in the new terminal remains the execution boundary.
      const plain = conversationPrompt(draft, attached).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
      const initialInput = mode === 'conversation' ? draft : plain ? '\x1b[200~' + plain + '\x1b[201~' : undefined
      if (mode === 'conversation' && attached.length) setConversationReferences(terminalId, () => attached)
      const result = await launchTerminalPreset({ terminalId, preset, workspaceId: workspace.id, workspacePath: workspace.path,
        cwd, initialView: mode, initialInput, shellProfileId: engine.value.startsWith('shell:') ? engine.value.slice(6) : undefined })
      if (!result?.ok) {
        if (result) setError(result.error)
        else if (attached.length) setConversationReferences(terminalId, () => [])
        return
      }
      if (!draft || result.prefilled) {
        if ((useDrafts.getState().text[draftKey] ?? '') === draft) {
          setText(draftKey, '')
          if (references.length) setConversationReferences(draftKey, () => [])
        }
      }
      const current = useWorkbenchNavigation.getState()
      if (!current.settings && current.page === navigation.page && useWorkspaceStore.getState().activeWorkspaceId === workspace.id) current.navigate('workspace')
    } catch (err) { setError(err instanceof Error ? err.message : t('common:navigation.launchError')) }
    finally { locked.current = false; setBusy(false) }
  }

  return <section className={styles.root} data-session-launcher aria-labelledby={headingId}>
    <div className={styles.inner}>
      <h1 id={headingId}>{t('common:conversationWelcome.title')}</h1>
      <p>{t(workspace ? 'common:conversationWelcome.hint' : 'common:emptyWorkspace.hint')}</p>
      {workspace ? <>
        <div className={styles.options}>
          <Select appearance="chip" className={styles.chip} dropdownClassName="workbench-option-list" role="combobox" ariaLabel={t('common:navigation.mode')} disabled={busy || !supportsChat}
            prefix={mode === 'terminal' ? <SquareTerminal /> : <MessageSquare />} value={mode}
            options={[{ value: 'terminal', label: t('terminal:conversation.terminal') }, { value: 'conversation', label: t('terminal:conversation.dialog') }]}
            onChange={value => setMode(value as ConversationDisplayMode)} />
          <Select appearance="chip" className={styles.chip} dropdownClassName="workbench-option-list" role="combobox" ariaLabel={t('common:navigation.project')} prefix={<Folder />}
            value={workspace.id} disabled={busy || importing} options={[...workspaces.map(ws => ({ value: ws.id, label: ws.name, icon: <Folder /> })), { value: 'add', label: t('common:workspace.add'), icon: <Plus /> }]} onChange={id => void selectProject(id)} />
          <Select appearance="chip" className={styles.chip} dropdownClassName="workbench-option-list" role="combobox" ariaLabel={t('common:navigation.engine')}
            value={engine?.value ?? ''} prefix={engine?.value === 'superagent' ? <JanusIcon /> : engine ? <TerminalPresetIcon preset={preset} /> : undefined} disabled={!engine || busy} options={engineOptions}
            onChange={value => { if (value === 'superagent') { useWorkbenchNavigation.getState().navigate('workspace'); void openSuperAgent() } else setChoice(value) }} />
        </div>
        {engine?.value === 'superagent' ? <button type="button" className={styles.addWorkspace} onClick={() => void launch()}>
          <JanusIcon size={14} />{t('common:navigation.start')}
        </button> : <form className={styles.composer} onSubmit={event => { event.preventDefault(); void launch() }}>
          <ConversationContext key={draftKey} inputRef={inputRef} terminalId={draftKey} workspacePath={cwd} references={references} draft={draft}
            setDraft={setDraft} disabled={busy} onImporting={setImporting} open={filesOpen} onOpenChange={setFilesOpen} pickerActive={false}>
            {addControl => <>
              <ConversationInput ref={inputRef} value={draft} references={references} workspacePath={cwd} onChange={setDraft} disabled={busy}
                className={styles.input} placeholder={t('common:navigation.prompt')} label={t('common:navigation.prompt')} title={t('common:navigation.start')}
                onKeyDown={event => {
                  if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && !event.defaultPrevented && !filesOpen) {
                    event.preventDefault(); void launch()
                  }
                }} />
              <div className={styles.controls}>
                {addControl}
                <div className={styles.trailing}>
                  <WorktreeSelect workspaceId={workspace.id} cwd={cwd} disabled={busy || importing} />
                  <button className={styles.start} data-has-draft={Boolean(draft.trim())} data-onboarding="new-terminal" type="submit" disabled={busy || importing || !engine} title={t('common:navigation.start')} aria-label={t('common:navigation.start')}>
                    {busy ? <LoaderCircle size={15} /> : <ArrowUp size={16} />}
                  </button>
                </div>
              </div>
            </>}
          </ConversationContext>
        </form>}
      </> : <div className={styles.emptyActions}>
        <button type="button" data-onboarding="add-workspace" className={styles.addWorkspace} onClick={() => void selectProject('add')}><Folder size={14} />{t('common:emptyWorkspace.chooseFolder')}</button>
        <LearningButton />
      </div>}
      {error && <p role="alert">{error}</p>}
    </div>
  </section>
}
