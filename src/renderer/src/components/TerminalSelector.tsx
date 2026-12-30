import { useEffect, useId, useRef, useState } from 'react'
import { Button, Select } from '@janusx/ui'
import { Folder, LoaderCircle, MessageSquare, Play, Plus, SquareTerminal, X } from 'lucide-react'
import type { TerminalPreset } from '@/types'
import { useWorkspaceStore } from '@/stores/workspace'
import { useSessionLauncherRequest, useWorkbenchNavigation } from '@/stores/workbench-navigation'
import { useWorktreeStore } from '@/stores/worktree'
import { useShellProfilesStore } from '@/stores/shell-profiles'
import { useConversationPreferences } from '@/stores/conversation-preferences'
import { activateWorkspaceScope, chooseAndCreateWorkspace, getActiveScopePath } from '@/features/workspace/actions'
import { useSessionLauncherFocus } from '@/hooks/useSessionLauncherFocus'
import { openSessionLauncher } from '@/lib/session-launcher'
import { useAppStore } from '@/stores/app'
import { launchTerminalPreset } from '@/lib/terminal-launch'
import { executionCapability } from '@/lib/execution-capabilities'
import { useI18n } from '@/i18n/useI18n'
import { getTerminalPresetMeta } from '../../../shared/terminalLaunch'
import { listVisibleCliPresets, listVisibleShellEntries } from '../../../shared/shellProfiles'
import type { ConversationDisplayMode } from '../../../shared/conversation-display'
import { TerminalPresetIcon } from './ui/TerminalPresetIcon'
import { WorktreeSelect } from './WorktreeSelect'
import { TerminalInstallBadge } from './ui/TerminalInstallBadge'
import { LearningButton } from './onboarding/LearningButton'
import { useOnboardingStore } from '@/stores/onboarding'
import { useSuperAgentEnabled } from '@/lib/superagent-plugin'
import { openSuperAgent } from '@/lib/superagent-navigation'
import { JanusIcon } from './ui/JanusIcon'
import styles from './TerminalSelector.module.css'

// weave:workbench-new-session
let lastEngine = 'codex'
let lastView: { preference: ConversationDisplayMode; mode: ConversationDisplayMode } | undefined

export function TerminalSelector({ compact = false }: { compact?: boolean }) {
  const { t } = useI18n()
  const headingId = useId()
  const workspaces = useWorkspaceStore(s => s.workspaces)
  const activeId = useWorkspaceStore(s => s.activeWorkspaceId)
  const request = useSessionLauncherRequest(activeId)
  const [target, setTarget] = useState<{ id: string; cwd?: string }>()
  const workspace = workspaces.find(ws => ws.id === (target?.id ?? request?.target?.workspaceId ?? activeId))
  const paneId = workspace && request?.target?.workspaceId === workspace.id ? request.target.paneId : undefined
  const activePath = useWorktreeStore(s => workspace && s.activePaths[workspace.id])
  const cwd = (target ? target.cwd : request?.target?.cwd) ?? activePath ?? workspace?.path ?? ''
  const settings = useShellProfilesStore(s => s.settings)
  const initialView = useConversationPreferences(s => s.initialView)
  const superAgent = useSuperAgentEnabled()
  const learning = useOnboardingStore(s => s.view === 'tour' && (s.record.intro.step === 'terminal' || s.record.intro.step === 'split'))
  const [choice, setChoice] = useState<string>()
  const [modeChoice, setMode] = useState<ConversationDisplayMode | undefined>(lastView?.preference === initialView ? lastView.mode : undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const locked = useRef(false)
  const choosingFolder = useRef(false)
  const { root, start, dismiss } = useSessionLauncherFocus(request, choosingFolder)
  const cli = listVisibleCliPresets(settings)
  const shells = listVisibleShellEntries(settings)
  const engineOptions = [
    ...cli.map(preset => ({ value: preset as string, label: getTerminalPresetMeta(preset).label, icon: <span className={styles.optionIcon}><TerminalPresetIcon preset={preset} /><TerminalInstallBadge preset={preset} workspaceId={workspace?.id} compact inOption /></span> })),
    ...shells.map(entry => ({ value: 'shell:' + entry.id, label: entry.name, icon: <TerminalPresetIcon preset="shell" /> })),
    ...(superAgent && !paneId && !request?.besideAgent ? [{ value: 'superagent', label: 'Janus SuperAgent', icon: <JanusIcon /> }] : []),
  ]
  // Practice in the real launcher, without changing the user's usual engine or view.
  const practiceShell = learning && (shells.find(entry => entry.isDefault) ?? shells[0])
  const preferred = choice ?? (practiceShell ? 'shell:' + practiceShell.id : lastEngine)
  const engine = engineOptions.find(option => option.value === preferred) ?? engineOptions[0]
  const preset: TerminalPreset = engine && cli.some(item => item === engine.value) ? engine.value as TerminalPreset : 'shell'
  const supportsChat = executionCapability('conversation', preset, cwd).status === 'available'
  const mode = supportsChat ? modeChoice ?? initialView : 'terminal'

  useEffect(() => {
    void useShellProfilesStore.getState().load()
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
        const sourceNavigation = useWorkbenchNavigation.getState()
        choosingFolder.current = true
        const added = await chooseAndCreateWorkspace().finally(() => { choosingFolder.current = false })
        if (!added) return
        useWorkspaceStore.getState().addWorkspace(added)
        if (sourceNavigation !== useWorkbenchNavigation.getState() || useWorkspaceStore.getState().activeWorkspaceId !== activeId) return
        id = added.id
        if (!activeId) {
          const refresh = activateWorkspaceScope(id)
          openSessionLauncher()
          await refresh
          return
        }
      }
      setTarget({ id })
    } catch (err) { setError(err instanceof Error ? err.message : String(err)) }
  }

  async function launch() {
    if (!workspace || !engine || locked.current) return
    locked.current = true
    setBusy(true)
    setError('')
    const navigation = useWorkbenchNavigation.getState()
    const sourcePath = getActiveScopePath()
    const sourceTerminal = useWorkspaceStore.getState().activeTerminalId
    const reveal = (terminalId?: string) => {
      const source = useWorkspaceStore.getState()
      if (useWorkbenchNavigation.getState() !== navigation || source.activeWorkspaceId !== activeId
        || source.activeTerminalId !== sourceTerminal || getActiveScopePath() !== sourcePath
        || !source.workspaces.some(item => item.id === workspace.id)) return false
      // Scope changes synchronously. The file tree refresh finishes independently.
      void activateWorkspaceScope(workspace.id, cwd).catch(() => {})
      if (terminalId) {
        useWorkspaceStore.getState().setActiveTerminal(terminalId, paneId)
        if (request?.besideAgent) {
          useWorkbenchNavigation.setState({ superAgentSide: navigation.superAgentSide ?? (navigation.superAgent ? 'right' : null) })
        }
        useAppStore.getState().setLoadState('terminal-active')
      }
      navigation.navigate('workspace', terminalId)
      return true
    }
    try {
      if (engine.value === 'superagent') {
        if (reveal()) {
          openSuperAgent()
          if (!learning) lastEngine = engine.value
        }
        return
      }
      const result = await launchTerminalPreset({
        preset, workspaceId: workspace.id, workspacePath: workspace.path, cwd, initialView: mode,
        shellProfileId: engine.value.startsWith('shell:') ? engine.value.slice(6) : undefined,
        revealTerminal: reveal,
      })
      if (result?.ok) {
        if (!learning) {
          lastEngine = engine.value
          if (supportsChat) lastView = { preference: initialView, mode }
        }
      } else if (result) setError(result.error)
    } catch (err) { setError(err instanceof Error ? err.message : t('common:navigation.launchError')) }
    finally { locked.current = false; setBusy(false) }
  }

  const refreshState = busy ? 'pending' : 'ready'
  return <section ref={root} tabIndex={-1} role={compact ? 'dialog' : undefined} data-refresh-content={compact ? refreshState : undefined}
    className={compact ? styles.popover : styles.root} data-session-launcher={compact ? 'compact' : 'inline'} aria-labelledby={headingId}>
    <div className={styles.inner} data-refresh-content={compact ? undefined : refreshState}>
      <div className={styles.heading}><h1 id={headingId}>{t(workspace ? 'common:navigation.newSession' : 'common:emptyWorkspace.title')}</h1>
        {(compact || request?.besideAgent) && <button type="button" aria-label={t('common:action.close')} onClick={() => dismiss(true)}><X size={14} /></button>}
      </div>
      {workspace ? <form data-onboarding="launcher" onSubmit={event => { event.preventDefault(); void launch() }}>
        <div className={styles.scope}>
          <div className={styles.field}>{compact && <span>{t('common:workspace.label')}</span>}
          <Select dropdownBoundary="[data-launcher-boundary]" appearance={compact ? 'chip' : 'inline'} className={styles.chip} dropdownClassName="workbench-option-list" role="combobox"
            ariaLabel={t('common:navigation.project')} prefix={<Folder />} value={workspace.id} disabled={busy}
            options={[...workspaces.map(ws => ({ value: ws.id, label: ws.name, icon: <Folder /> })),
              { value: 'add', label: t('common:workspace.add'), icon: <Plus /> }]}
            onChange={id => void selectProject(id)} /></div>
          <WorktreeSelect workspaceId={workspace.id} cwd={cwd} disabled={busy} compact={compact} onChange={path => setTarget({ id: workspace.id, cwd: path })} />
        </div>
        <div className={styles.controls}>
          <div className={styles.field}>{compact && <span>{t('common:navigation.engineLabel')}</span>}
          <Select dropdownBoundary="[data-launcher-boundary]" appearance="chip" className={styles.chip} dropdownClassName="workbench-option-list" role="combobox"
            ariaLabel={t('common:navigation.engine')} value={engine?.value ?? ''}
            prefix={engine?.value === 'superagent' ? <JanusIcon /> : engine ? <TerminalPresetIcon preset={preset} /> : undefined}
            disabled={!engine || busy} options={engineOptions} onChange={setChoice} /></div>
          {supportsChat && compact && <fieldset className={styles.views}><legend>{t('common:navigation.mode')}</legend><div>
            {(['conversation', 'terminal'] as const).map(view => <label key={view}>
              <input type="radio" name={headingId} value={view} disabled={busy} checked={mode === view} onChange={() => setMode(view)} />
              {view === 'terminal' ? <SquareTerminal size={13} /> : <MessageSquare size={13} />}
              {t(view === 'terminal' ? 'terminal:conversation.terminal' : 'terminal:conversation.dialog')}
            </label>)}
          </div></fieldset>}
          {supportsChat && !compact && <Select dropdownBoundary="[data-launcher-boundary]" appearance="chip" className={styles.chip} dropdownClassName="workbench-option-list" role="combobox"
            ariaLabel={t('common:navigation.mode')} disabled={busy} prefix={mode === 'terminal' ? <SquareTerminal /> : <MessageSquare />} value={mode}
            options={[{ value: 'terminal', label: t('terminal:conversation.terminal') }, { value: 'conversation', label: t('terminal:conversation.dialog') }]}
            onChange={value => setMode(value as ConversationDisplayMode)} />}
          <Button type="submit" variant="primary" ref={start} size="small" className={styles.start} data-onboarding="new-terminal"
            disabled={busy || !engine} aria-busy={busy}>
            {busy ? <LoaderCircle size={13} aria-hidden /> : <Play size={13} aria-hidden />}
            {t('common:navigation.start')}{compact && <kbd aria-hidden>↵</kbd>}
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
