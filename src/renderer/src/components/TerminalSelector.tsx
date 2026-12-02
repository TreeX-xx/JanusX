import { useEffect, useId, useRef, useState } from 'react'
import { Button, Select } from '@janusx/ui'
import { Folder, LoaderCircle, MessageSquare, Play, Plus, SquareTerminal } from 'lucide-react'
import type { TerminalPreset } from '@/types'
import { useWorkspaceStore } from '@/stores/workspace'
import { useWorkbenchNavigation } from '@/stores/workbench-navigation'
import { useWorktreeStore } from '@/stores/worktree'
import { useShellProfilesStore } from '@/stores/shell-profiles'
import { useConversationPreferences } from '@/stores/conversation-preferences'
import { activateWorkspaceScope, chooseAndCreateWorkspace, getActiveScopePath } from '@/features/workspace/actions'
import { launchTerminalPreset, warmDefaultShellCache, warmShellProfilesCache, warmTerminalCreatePath } from '@/lib/terminal-launch'
import { executionCapability } from '@/lib/execution-capabilities'
import { useI18n } from '@/i18n/useI18n'
import { getTerminalPresetMeta } from '../../../shared/terminalLaunch'
import { listVisibleCliPresets, listVisibleShellEntries } from '../../../shared/shellProfiles'
import type { ConversationDisplayMode } from '../../../shared/conversation-display'
import { TerminalPresetIcon } from './ui/TerminalPresetIcon'
import { WorktreeSelect } from './WorktreeSelect'
import { TerminalInstallBadge } from './ui/TerminalInstallBadge'
import { LearningButton } from './onboarding/LearningButton'
import { useSuperAgentEnabled } from '@/lib/superagent-plugin'
import { openSuperAgent } from '@/lib/superagent-navigation'
import { JanusIcon } from './ui/JanusIcon'
import styles from './TerminalSelector.module.css'

// Note: .agents/notes/workbench/module.md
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
  const locked = useRef(false)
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
  useEffect(() => { setError('') }, [activeId, cwd, engine?.value, mode])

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
    if (!workspace || !engine || locked.current) return
    if (engine.value === 'superagent') {
      useWorkbenchNavigation.getState().navigate('workspace')
      openSuperAgent()
      return
    }
    locked.current = true
    setBusy(true)
    setError('')
    const navigation = useWorkbenchNavigation.getState()
    try {
      const result = await launchTerminalPreset({
        preset, workspaceId: workspace.id, workspacePath: workspace.path, cwd, initialView: mode,
        shellProfileId: engine.value.startsWith('shell:') ? engine.value.slice(6) : undefined,
      })
      if (!result?.ok) {
        if (result) setError(result.error)
        return
      }
      const current = useWorkbenchNavigation.getState()
      if (!current.settings && current.page === navigation.page && useWorkspaceStore.getState().activeWorkspaceId === workspace.id && getActiveScopePath() === cwd) {
        current.navigate('workspace', result.terminalId)
      }
    } catch (err) { setError(err instanceof Error ? err.message : t('common:navigation.launchError')) }
    finally { locked.current = false; setBusy(false) }
  }

  return <section className={styles.root} data-session-launcher aria-labelledby={headingId}>
    <div className={styles.inner} data-refresh-content={busy ? 'pending' : 'ready'}>
      <h1 id={headingId}>{t(workspace ? 'common:navigation.newSession' : 'common:emptyWorkspace.title')}</h1>
      {workspace ? <form onSubmit={event => { event.preventDefault(); void launch() }}>
        <div className={styles.scope}>
          <Select appearance="inline" className={styles.chip} dropdownClassName="workbench-option-list" role="combobox"
            ariaLabel={t('common:navigation.project')} prefix={<Folder />} value={workspace.id} disabled={busy}
            options={[...workspaces.map(ws => ({ value: ws.id, label: ws.name, icon: <Folder /> })),
              { value: 'add', label: t('common:workspace.add'), icon: <Plus /> }]}
            onChange={id => void selectProject(id)} />
          <WorktreeSelect workspaceId={workspace.id} cwd={cwd} disabled={busy} />
        </div>
        <div className={styles.controls}>
          <Select appearance="chip" className={styles.chip} dropdownClassName="workbench-option-list" role="combobox"
            ariaLabel={t('common:navigation.engine')} value={engine?.value ?? ''}
            prefix={engine?.value === 'superagent' ? <JanusIcon /> : engine ? <TerminalPresetIcon preset={preset} /> : undefined}
            disabled={!engine || busy} options={engineOptions} onChange={setChoice} />
          {supportsChat && <Select appearance="chip" className={styles.chip} dropdownClassName="workbench-option-list" role="combobox"
            ariaLabel={t('common:navigation.mode')} disabled={busy} prefix={mode === 'terminal' ? <SquareTerminal /> : <MessageSquare />} value={mode}
            options={[{ value: 'terminal', label: t('terminal:conversation.terminal') }, { value: 'conversation', label: t('terminal:conversation.dialog') }]}
            onChange={value => setMode(value as ConversationDisplayMode)} />}
          <Button type="submit" variant="primary" size="small" className={styles.start} data-onboarding="new-terminal"
            disabled={busy || !engine} aria-busy={busy}>
            {busy ? <LoaderCircle size={13} aria-hidden /> : <Play size={13} aria-hidden />}
            {t('common:navigation.start')}
          </Button>
        </div>
      </form> : <>
        <p>{t('common:emptyWorkspace.hint')}</p>
        <div className={styles.emptyActions}>
          <Button size="small" data-onboarding="add-workspace" onClick={() => void selectProject('add')}>
            <Folder size={14} />{t('common:emptyWorkspace.chooseFolder')}
          </Button>
          <LearningButton />
        </div>
      </>}
      {error && <p role="alert">{error}</p>}
    </div>
  </section>
}
