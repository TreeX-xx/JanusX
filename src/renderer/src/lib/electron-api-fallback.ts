import { APP_REPOSITORY_URL, UPDATER_RELEASES_URL } from '../../../shared/ipc/updater'
import { EXPERIMENTAL_ENABLED_ALL } from '../../../shared/ipc/experimental'
import { DEFAULT_APPEARANCE, readAppearance, type AppearancePreferences, type AppearanceSnapshot } from '../../../shared/ipc/theme'
import type { ExternalCliToolId } from '../../../shared/ipc/external-cli'

export function installElectronApiFallback(): void {
  if (window.electron) return

  const appearanceKey = 'janusx-preview-appearance'
  const languageKey = 'janusx-preview-language'
  const colorScheme = window.matchMedia?.('(prefers-color-scheme: dark)')
  function storedAppearance(): AppearancePreferences | null {
    try {
      const raw = localStorage.getItem(appearanceKey)
      return raw === null ? null : readAppearance(JSON.parse(raw))
    } catch { return null }
  }
  async function appearance(): Promise<AppearanceSnapshot> {
    const saved = storedAppearance() ?? { ...DEFAULT_APPEARANCE, theme: await window.electron.theme.get() }
    document.documentElement.style.zoom = saved.uiZoom === 100 ? '' : String(saved.uiZoom / 100)
    return { ...saved, systemDark: saved.followSystemTheme && Boolean(colorScheme?.matches) }
  }
  window.electron = {
    blueprintReview: {
      repairPrepare: () => Promise.reject(new Error('Electron repair API is unavailable')),
      repairDiff: () => Promise.reject(new Error('Electron repair API is unavailable')),
      repairUndo: () => Promise.reject(new Error('Electron repair API is unavailable')),
      repairRetryReview: () => Promise.reject(new Error('Electron repair API is unavailable')),
      activityRead: () => Promise.reject(new Error('Electron review API is unavailable')),
      onActivityChanged: () => () => {},
      onResultsChanged: () => () => {},
      onReadChanged: () => () => {},
      markRead: () => Promise.reject(new Error('Electron Note reading API is unavailable')),
      undoRead: () => Promise.reject(new Error('Electron Note reading API is unavailable')),
      read: () => Promise.reject(new Error('Electron review API is unavailable')),
      readSaved: () => Promise.reject(new Error('Electron review API is unavailable')),
      run: () => Promise.reject(new Error('Electron review API is unavailable')),
      close: () => Promise.reject(new Error('Electron review API is unavailable')),
      cancel: () => Promise.resolve(),
      settingsGet: () => Promise.reject(new Error('Electron review API is unavailable')),
      settingsUpdate: () => Promise.reject(new Error('Electron review API is unavailable')),
      configurationTest: () => Promise.reject(new Error('Electron review API is unavailable')),
      credentialStatus: () => Promise.resolve(false),
      credentialGet: () => Promise.reject(new Error('Electron review API is unavailable')),
      credentialSet: () => Promise.reject(new Error('Electron review API is unavailable')),
      mcpStatus: () => Promise.reject(new Error('Electron Note MCP API is unavailable')),
      mcpChange: () => Promise.reject(new Error('Electron Note MCP API is unavailable')),
      mcpProbe: () => Promise.reject(new Error('Electron Note MCP API is unavailable')),
    },
    platform: inferPlatform(),
    workspace: {
      initialize: () => Promise.resolve({ loadState: 'no-workspace', workspaces: [], activeWorkspaceId: null }),
      list: () => Promise.resolve([]),
      load: () => Promise.reject(new Error('Electron workspace API is unavailable')),
      create: () => Promise.reject(new Error('Electron workspace API is unavailable')),
      update: () => Promise.reject(new Error('Electron workspace API is unavailable')),
      delete: () => Promise.resolve({ success: false }),
    },
    fileTree: {
      load: () => Promise.resolve([]),
      children: () => Promise.resolve([]),
      createFile: () => Promise.resolve({ success: false, error: 'Electron file tree API is unavailable' }),
      createDirectory: () => Promise.resolve({ success: false, error: 'Electron file tree API is unavailable' }),
      rename: () => Promise.resolve({ success: false, error: 'Electron file tree API is unavailable' }),
      move: () => Promise.resolve({ success: false, error: 'Electron file tree API is unavailable' }),
      delete: () => Promise.resolve({ success: false, error: 'Electron file tree API is unavailable' }),
      reveal: () => Promise.resolve({ success: false, error: 'Electron file tree API is unavailable' }),
      onChanged: () => () => {},
    },
    file: {
      importConversationAttachment: () => Promise.reject(new Error('Electron attachment API is unavailable')),
      openHtmlPreview: unavailable,
      openPreviewLink: async (url) => { window.open(url, '_blank', 'noopener,noreferrer') },
      updateHtmlPreview: unavailable,
      closeHtmlPreview: unavailable,
      read: () => Promise.resolve({ error: 'Electron file API is unavailable' }),
      save: () => Promise.resolve({ error: 'Electron file API is unavailable' }),
      readBinary: () => Promise.resolve({ error: 'Electron file API is unavailable' }),
      stat: () => Promise.resolve({ error: 'Electron file API is unavailable' }),
      reveal: () => Promise.resolve({ success: false, error: 'Electron file API is unavailable' }),
    },
    terminal: {
      conversation: () => Promise.resolve(null),
      conversationCommand: () => Promise.reject(new Error('Electron conversation API is unavailable')),
      onConversation: () => () => {},
      warmup: () => Promise.resolve({ ok: true }),
      create: () => Promise.reject(new Error('Electron terminal API is unavailable')),
      replay: () => Promise.resolve({ data: '', seq: 0 }),
      kill: () => Promise.resolve({ success: true }),
      input: () => {},
      resize: () => {},
      submitLine: () => {},
      onData: () => () => {},
      onCreated: () => () => {},
      onExit: () => () => {},
      onFocus: () => () => {},
      onStatus: () => () => {},
      onTelemetry: () => () => {},
      onTurnChanges: () => () => {},
    },
    project: {
      detect: () => unavailableProjectResult(),
      detectWithDetails: () => unavailableProjectResult(),
      readConfig: () => unavailableProjectResult(),
      writeConfig: () => unavailableProjectResult(),
      createDefaultConfig: () => unavailableProjectResult(),
      validateConfig: () => unavailableProjectResult(),
      test: () => unavailableProjectResult(),
      run: () => unavailableProjectResult(),
      stop: () => unavailableProjectResult(),
      list: () => unavailableProjectResult(),
      get: () => unavailableProjectResult(),
      schemas: () => unavailableProjectResult(),
    },
    browser: {
      onShowRequested: () => () => {},
      createSurface: unavailable,
      destroySurface: unavailable,
      popOut: unavailable,
      embed: unavailable,
      setBounds: unavailable,
      getState: () => Promise.resolve(null),
      getHiddenFrame: () => Promise.resolve(null),
      openTab: unavailable,
      closeTab: unavailable,
      activateTab: unavailable,
      navigate: unavailable,
      goBack: unavailable,
      goForward: unavailable,
      reload: unavailable,
      onStateChanged: () => () => {},
      onAgentControlChanged: () => () => {},
    },
    controls: {
      clients: async () => [], changeClient: async () => { throw new Error('Browser host unavailable') }, probeClient: async () => ({ ok: false, error: 'Browser host unavailable' }),
      get: async () => ({ browser: { enabled: true, timeoutMs: 15000 }, computer: { enabled: false, executable: '' } }),
      update: async settings => ({ browser: settings.browser ?? { enabled: true, timeoutMs: 15000 }, computer: { enabled: false, executable: '', ...settings.computer } }),
      status: async () => ({ browser: { enabled: false, provider: 'chrome-devtools-mcp' as const, version: '1.12.0', state: 'unavailable' as const, active: false }, computer: { provider: 'cua-driver' as const, configured: false, connected: false as const } }),
      openComputerPermission: async () => {}, stopComputer: async () => {}, computerActivity: async () => [],
      stop: async () => {}, checkComputer: async () => ({ available: false }),
    },
    knowledge: {
      contracts: () => unavailableKnowledge(),
      bootstrap: () => unavailableKnowledge(),
      observe: () => unavailableKnowledge(),
      listObservations: () => unavailableKnowledge(),
      pruneObservations: () => unavailableKnowledge(),
      observationRevocationContext: () => unavailableKnowledge(),
      revokeObservation: () => unavailableKnowledge(),
      observationRevocations: () => unavailableKnowledge(),
      autoPruneObservations: () => unavailableKnowledge(),
      resolveObservationContent: () => unavailableKnowledge(),
      retentionStats: () => unavailableKnowledge(),
      listAudit: () => unavailableKnowledge(),
      auditPage: () => unavailableKnowledge(),
      auditStats: () => unavailableKnowledge(),
      listCandidates: () => unavailableKnowledge(),
      rejectCandidate: () => unavailableKnowledge(),
      applyCandidate: () => unavailableKnowledge(),
      factReviewContext: () => unavailableKnowledge(),
      listTruth: () => unavailableKnowledge(),
      processNow: () => unavailableKnowledge(),
      processingStats: () => unavailableKnowledge(),
      userMemoryOverview: () => unavailableKnowledge(),
      personalProfileEditContext: () => unavailableKnowledge(),
      savePersonalProfile: () => unavailableKnowledge(),
      importLegacyPersonalMemory: () => unavailableKnowledge(),
      migrateLegacyEpisodes: () => unavailableKnowledge(),
      candidateAction: () => unavailableKnowledge(),
      forgetPersonalMemory: () => unavailableKnowledge(),
      proposePersonalMemoryCorrection: () => unavailableKnowledge(),
      getPersonalSettings: () => unavailableKnowledge(),
      updatePersonalSettings: () => unavailableKnowledge(),
      getSettings: () => unavailableKnowledge(),
      updateSettings: () => unavailableKnowledge(),
    },
    janus: {
      listBlueprints: () => unavailableJanus(),
      listBlueprintSummaries: () => unavailableJanus(),
      loadBlueprint: () => unavailableJanus(),
      createBlueprint: () => unavailableJanus(),
      updateBlueprint: () => unavailableJanus(),
      deleteBlueprint: () => unavailableJanus(),
      createNode: () => unavailableJanus(),
      updateNode: () => unavailableJanus(),
      deleteNode: () => unavailableJanus(),
      replaceNodeFeatures: () => unavailableJanus(),
      addNodeFeature: () => unavailableJanus(),
      updateNodeFeature: () => unavailableJanus(),
      deleteNodeFeature: () => unavailableJanus(),
      focusNode: () => unavailableJanus(),
      bindTerminal: () => unavailableJanus(),
      analyze: () => unavailableJanus(),
      applyAnalysisPatch: () => unavailableJanus(),
      listAnalyses: () => unavailableJanus(),
      applyAnalysis: () => unavailableJanus(),
      listRequirementCandidates: () => unavailableJanus(),
      acceptRequirementCandidate: () => unavailableJanus(),
      rejectRequirementCandidate: () => unavailableJanus(),
      acceptDiscovered: () => unavailableJanus(),
      listMaintenanceTasks: () => unavailableJanus(),
      listMaintenanceAudits: () => unavailableJanus(),
      startMaintenanceTask: () => unavailableJanus(),
      applyMaintenanceChangeSet: () => unavailableJanus(),
      previewMaintenanceChangeSet: () => unavailableJanus(),
      cancelMaintenanceTask: () => unavailableJanus(),
      completeMaintenanceTask: () => unavailableJanus(),
      dismissMaintenanceProposal: () => unavailableJanus(),
      prepareMaintenanceUndo: () => unavailableJanus(),
      applyMaintenanceUndo: () => unavailableJanus(),
      composeDispatchBrief: () => unavailableJanus(),
      onAnalysisResult: () => () => {},
      onDiscovered: () => () => {},
      onMaintenanceTask: () => () => {},
    },
    harness: {
      workspaceStatus: () => unavailableJanus(),
      initPreview: () => unavailableJanus(),
      initApply: () => unavailableJanus(),
      initUndo: () => unavailableJanus(),
      noteRead: () => unavailableJanus(),
      taskRead: () => unavailableJanus(),
      taskAdopt: () => unavailableJanus(),
      resolve: () => unavailableJanus(),
      projectGraph: () => unavailableJanus(),
      rescan: () => unavailableJanus(),
      getRev: () => unavailableJanus(),
      warmup: () => unavailableJanus(),
      noteSnapshot: () => unavailableJanus(),
      apply: () => unavailableJanus(),
      getBindings: () => unavailableJanus(),
      setBinding: () => unavailableJanus(),
      sharePreview: () => unavailableJanus(),
      shareExport: () => unavailableJanus(),
      shareImportPreview: () => unavailableJanus(),
      shareImportApply: () => unavailableJanus(),
      runPrepare: () => unavailableJanus(),
      runStart: () => unavailableJanus(),
      runStatus: () => unavailableJanus(),
      runList: () => unavailableJanus(),
      runCancel: () => unavailableJanus(),
      runCloseout: () => unavailableJanus(),
      runHandoff: () => unavailableJanus(),
      runHandoffRead: () => unavailableJanus(),
      runTakeover: () => unavailableJanus(),
      runThreads: () => unavailableJanus(),
      runThread: () => unavailableJanus(),
      runTranscript: () => unavailableJanus(),
      runThreadClose: () => unavailableJanus(),
      runReview: () => unavailableJanus(),
      runFinish: () => unavailableJanus(),
      runRepair: () => unavailableJanus(),
      noteChatChanges: async () => [],
      undoPreview: () => unavailableJanus(),
      undoApply: () => unavailableJanus(),
      migratePreview: () => unavailableJanus(),
      migrateApply: () => unavailableJanus(),
      runExecute: () => unavailableJanus(),
      runPause: () => unavailableJanus(),
      runResume: () => unavailableJanus(),
      runRebaseline: () => unavailableJanus(),
      runAbort: () => unavailableJanus(),
      onChanged: () => () => {},
    },
    office: {
      detect: unavailable, listFiles: unavailable, startPreview: unavailable, stopPreview: unavailable,
      reloadPreview: unavailable, buildPrompt: unavailable,
      onFilesChanged: () => () => {}, onWatchEvicted: () => () => {},
    },
    workflowx: {
      detect: (workspaceId: string | null) => Promise.resolve({ workspaceId, status: 'uncertain' as const, sources: [], checkedAt: Date.now(), unavailable: true }),
      openRepository: () => Promise.resolve(false),
    },
    externalCli: {
      detect: () => Promise.resolve({ toolId: 'claude' as const, installed: false, runnable: false, hint: 'Electron API is unavailable' }),
      latest: () => Promise.resolve({ toolId: 'claude' as const }),
      install: () => Promise.resolve({ toolId: 'claude' as const, success: false, error: 'Electron API is unavailable' }),
      applyProvider: () => Promise.resolve({ success: false, error: 'Electron API is unavailable' }),
      syncState: () => Promise.resolve({ claude: null }),
      rollbackProfile: () => Promise.resolve({ success: false, error: 'Electron API is unavailable' }),
      readTerminalModel: (toolId: ExternalCliToolId) => Promise.resolve({ toolId, configPath: null, exists: false, error: 'Electron API is unavailable' }),
      applyTerminalModel: () => Promise.resolve({ success: false, error: 'Electron API is unavailable' }),
      rollbackTerminal: () => Promise.resolve({ success: false, error: 'Electron API is unavailable' }),
    },
    llm: {
      getConfiguration: unavailable, saveProvider: unavailable, applyBinding: unavailable,
      getNativeLoginStatus: () => Promise.resolve({ status: 'unknown', checkedAt: '' }),
      startNativeLogin: () => Promise.resolve({ success: false, error: 'Electron API is unavailable' }),
      stopNativeLogin: () => Promise.resolve(),
      getTerminalProviders: unavailable, getRuntimeStatus: unavailable, saveTerminalProvider: unavailable,
      testConnection: unavailable, discoverModels: unavailable, removeTerminalProvider: unavailable, setTerminalDefault: unavailable,
      getTerminalDefault: unavailable, listModels: unavailable,
      getModelCatalog: unavailable, getChatModelBudget: unavailable, refreshModelCatalog: unavailable, getAdapters: unavailable,
      chat: unavailable, startChatStream: () => {}, abortChat: unavailable,
      steerChat: () => Promise.resolve({ accepted: false, error: 'Electron LLM API is unavailable' }),
      cancelSteerChat: () => Promise.resolve({ cancelled: false }),
      answerQuestion: () => Promise.resolve({ accepted: false, error: 'Electron LLM API is unavailable' }),
      onDelta: () => () => {}, onDone: () => () => {}, onError: () => () => {}, onRecallTrace: () => () => {},
      onToolTrace: () => () => {}, onAgentEvent: () => () => {},
    },
    agent: {
      start: unavailable, cancel: unavailable, cancelAll: unavailable, listSessions: unavailable,
      onEvent: () => () => {}, onNotification: () => () => {}, onHookEvent: () => () => {},
    },
    agentRuntime: {
      createSession: unavailable, executeTool: unavailable, cancelSession: unavailable,
      resolveApproval: () => Promise.resolve(false), getSession: () => Promise.resolve(null),
      setApprovalMode: () => Promise.resolve(null),
      queryPolicyAudit: () => Promise.resolve([]),
      executeFunctionCall: unavailable, executePlannerStep: unavailable,
      onEvent: () => () => {},
    },
    checkpoint: {
      create: unavailable, finalize: unavailable, restore: unavailable, list: unavailable,
      diff: unavailable, diffAll: unavailable, records: unavailable, delete: unavailable, clearAll: unavailable,
      onEvent: () => () => {}, onReady: () => () => {},
    },
    session: {
      list: () => Promise.resolve([]),
      recent: () => Promise.resolve({ sessions: [], bindings: {} }),
      refreshLiveTitles: async () => {},
      get: () => Promise.resolve(null),
      continue: unavailable,
      resendHandoff: unavailable,
      onEvent: () => () => {},
      scanExternal: () => Promise.resolve({ scanned: 0, imported: 0, updated: 0, skipped: 0 }),
      getTranscript: () => Promise.resolve(null),
      saveLayout: () => Promise.resolve({ success: false }),
      getLayout: () => Promise.resolve(null),
      clearLayout: () => Promise.resolve({ success: false }),
    },
    worktree: {
      list: () => Promise.resolve([]),
      identity: () => Promise.resolve(null),
      avatar: () => Promise.resolve({ dataUrl: null, cached: false }),
      create: unavailable,
      cancelCreate: unavailable,
      delete: unavailable,
      status: unavailable,
      deleteBranch: unavailable,
      shipDiff: unavailable,
      shipMerge: unavailable,
      shipAbort: unavailable,
      unwatch: () => Promise.resolve({ success: true }),
      onChanged: () => () => {},
    },
    hosted: {
      repository: async () => null,
      overview: async () => { throw new Error('Repository overview is unavailable outside the desktop app') },
      image: async () => { throw new Error('Repository images are unavailable outside the desktop app') },
      browse: async () => ({ items: [], nextPage: null }),
      detail: async () => { throw new Error('Repository details are unavailable outside the desktop app') },
      discussion: async () => ({ items: [], nextPage: null }),
      mutate: async () => { throw new Error('Repository writes are unavailable outside the desktop app') },
      loginStart: async () => { throw new Error('Sign-in requires the desktop app') },
      loginRead: async () => { throw new Error('Sign-in requires the desktop app') },
      loginInput: async () => undefined,
      loginStop: async () => undefined,
      detect: () => Promise.resolve(null),
      listReviews: () => Promise.resolve([]),
      checks: () => Promise.resolve([]),
      failedLogs: () => Promise.resolve([]),
      createReview: unavailable,
      mergeReview: unavailable,
      connection: () => Promise.resolve(null),
      listIssues: () => Promise.resolve([]),
      listComments: () => Promise.resolve([]),
      postComment: unavailable,
      setAutoMerge: unavailable,
    },
    git: {
      remoteVersions: unavailable,
      status: unavailable, log: unavailable, history: unavailable, diff: unavailable, changeSource: unavailable, commitFileDiff: unavailable, stage: unavailable, unstage: unavailable,
      commit: unavailable, push: unavailable, pull: unavailable, discard: unavailable, commitChanges: unavailable, fileBaseline: unavailable,
    },
    notificationSettings: {
      get: unavailable,
      update: unavailable,
    },
    agentSettings: {      get: () => Promise.resolve({ approvalMode: 'per-action' as const, agentMaxSteps: 40, safeCompileAutoAllow: true }),
      update: (settings: { approvalMode?: unknown; agentMaxSteps?: unknown; safeCompileAutoAllow?: unknown }) => {
        const approvalMode = settings?.approvalMode === 'auto-run'
          ? ('auto-run' as const)
          : settings?.approvalMode === 'plan' ? ('plan' as const) : ('per-action' as const)
        const parsed = typeof settings?.agentMaxSteps === 'string' ? Number(settings.agentMaxSteps) : settings?.agentMaxSteps
        const agentMaxSteps = typeof parsed !== 'number' || !Number.isFinite(parsed)
          ? 40
          : Math.min(100, Math.max(1, Math.floor(parsed)))
        const safeCompileAutoAllow = settings?.safeCompileAutoAllow === undefined ? true : settings.safeCompileAutoAllow === true
        return Promise.resolve({ approvalMode, agentMaxSteps, safeCompileAutoAllow })
      },
    },
    subAgentRun: { list: unavailable, onUpdated: () => () => {}, onRemoved: () => () => {} },
    experimental: {
      get: () => Promise.resolve({ ...EXPERIMENTAL_ENABLED_ALL }),
      update: (settings) => Promise.resolve({ ...EXPERIMENTAL_ENABLED_ALL, ...settings }),
    },
    theme: {
      get: async () => storedAppearance()?.theme ?? DEFAULT_APPEARANCE.theme,
      getPreferences: appearance,
      updatePreferences: async patch => {
        const current = await appearance()
        const theme = patch.theme === undefined ? current.theme : await window.electron.theme.update(patch.theme)
        localStorage.setItem(appearanceKey, JSON.stringify(readAppearance({ ...current, ...patch, theme })))
        return appearance()
      },
      onPreferencesChanged: callback => {
        const refresh = () => { void appearance().then(callback) }
        const onStorage = (event: StorageEvent) => { if (event.key === appearanceKey) refresh() }
        colorScheme?.addEventListener('change', refresh)
        window.addEventListener('storage', onStorage)
        return () => { colorScheme?.removeEventListener('change', refresh); window.removeEventListener('storage', onStorage) }
      },
      setSidebarAppearance: () => {},
      setSidebarTransparency: () => {},
      update: async theme => {
        localStorage.setItem(appearanceKey, JSON.stringify({ ...storedAppearance(), theme, followSystemTheme: false }))
        return theme
      },
      onChanged: () => () => {},
    },
    updater: {
      getState: () => Promise.resolve({
        phase: 'unsupported' as const,
        supported: false,
        unsupportedReason: 'dev-mode' as const,
        currentVersion: '',
        availableVersion: null,
        downloadPercent: null,
        releaseNotes: null,
        error: null,
      }),
      check: () => Promise.resolve({
        phase: 'unsupported' as const,
        supported: false,
        unsupportedReason: 'dev-mode' as const,
        currentVersion: '',
        availableVersion: null,
        downloadPercent: null,
        releaseNotes: null,
        error: null,
      }),
      download: () => Promise.resolve({
        phase: 'unsupported' as const,
        supported: false,
        unsupportedReason: 'dev-mode' as const,
        currentVersion: '',
        availableVersion: null,
        downloadPercent: null,
        releaseNotes: null,
        error: null,
      }),
      install: () => Promise.resolve({ ok: false, error: 'unsupported' }),
      onEvent: () => () => {},
      getSettings: () => Promise.resolve({ autoCheck: true }),
      updateSettings: (settings: { autoCheck?: unknown }) => Promise.resolve({
        autoCheck: settings?.autoCheck === undefined ? true : settings.autoCheck === true,
      }),
      openReleases: () => {
        window.open(UPDATER_RELEASES_URL, '_blank', 'noopener')
        return Promise.resolve()
      },
      openRepository: () => {
        window.open(APP_REPOSITORY_URL, '_blank', 'noopener')
        return Promise.resolve()
      },
    },
    team: {
      register: unavailable, login: unavailable, logout: unavailable, refresh: unavailable,
      me: unavailable, listTenants: unavailable, createTenant: unavailable, switchTenant: unavailable,
      inviteMember: unavailable, acceptInvite: unavailable, listMembers: unavailable,
      listProjects: unavailable, setRole: unavailable, setMemberStatus: unavailable,
    },
    remote: {
      status: unavailable, start: unavailable, stop: unavailable,
      approve: unavailable, reject: unavailable, revoke: unavailable,
    },
    roundtable: { listMeetings: unavailable, start: unavailable, advance: unavailable, end: unavailable, getState: unavailable, restore: unavailable, export: unavailable, buildBundle: unavailable, applyBundle: unavailable, onEvent: () => () => {} },
    dialog: { openDirectory: unavailable, saveFile: unavailable, showMessageBox: unavailable },
    window: {
      getFocused: () => Promise.resolve(document.hasFocus()),
      onFocusChanged: () => () => {},
      getMaximized: () => Promise.resolve(false),
      onMaximizedChanged: () => () => {},
      getFullScreen: () => Promise.resolve(false),
      onFullScreenChanged: () => () => {},
      setFullScreen: unavailable,
      minimize: unavailable,
      maximize: unavailable,
      close: unavailable,
      openEditor: unavailable,
      onMinimizedEditors: () => () => {},
      restoreEditor: () => {},
      editorHostReady: () => {},
      editorReceived: () => {},
      editorReady: () => {},
      onEditorCloseRequested: () => () => {},
      confirmEditorClose: unavailable,
      reportEditorViewed: () => {},
      onEditorViewed: () => () => {},
      embedEditor: unavailable,
      setAlwaysOnTop: unavailable,
      onEditorEmbedded: () => () => {},
      onEditorRefresh: () => () => {},
    },
    system: { getDefaultShell: unavailable, getPlatform: unavailable, openVSCode: unavailable, getRuntimeTelemetry: unavailable, listUsageLedger: unavailable, getHistorySources: unavailable, saveHistorySources: unavailable, pickHistorySource: unavailable,
      getLanguage: async () => localStorage.getItem(languageKey),
      setLanguage: async lang => localStorage.setItem(languageKey, lang),
      getSystemLocale: async () => navigator.language,
      onLanguageChanged: callback => {
        const changed = (event: StorageEvent) => { if (event.key === languageKey) callback(event.newValue ?? 'system') }
        window.addEventListener('storage', changed)
        return () => window.removeEventListener('storage', changed)
      },
      onPrepareQuit: () => () => {} },
    shellProfiles: {
      list: unavailable,
      save: unavailable,
      detect: () => Promise.resolve([]),
    },
    desktopToast: { ready: () => {}, painted: () => {}, action: () => {}, onShow: () => () => {}, onHide: () => () => {} },
    janusPersona: '',
  }
}

function unavailableProjectResult(): Promise<{ success: false; error: string }> {
  return Promise.resolve({ success: false, error: 'Electron project API is unavailable' })
}

function unavailableKnowledge(): Promise<never> {
  return Promise.reject(new Error('Electron knowledge API is unavailable'))
}

function unavailableJanus(): Promise<never> {
  return Promise.reject(new Error('Electron Janus API is unavailable'))
}

function unavailable(): Promise<never> {
  return Promise.reject(new Error('Electron API is unavailable'))
}

function inferPlatform(): NodeJS.Platform {
  const platform = navigator.platform.toLowerCase()
  if (platform.includes('win')) return 'win32'
  if (platform.includes('mac')) return 'darwin'
  if (platform.includes('linux')) return 'linux'
  return 'win32'
}
