/**
 * src/renderer/src/components/ProjectSettings.tsx
 *
 * 项目设置窗口
 * 集成：项目类型选择 + 配置表单 + JSON 编辑
 *
 * Note: 三栏改分体浮岛卡（错峰入场 + 框线定界 + 主题令牌收编）— see .agents/notes/workbench/run-config-island-cards.md
 */

import { lazy, Suspense, useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { Play, Save, ScanSearch, Square, SquareTerminal, TestTube2 } from 'lucide-react'
import { ProjectType } from '@/types/project'
import type { LaunchConfig, DetectResult, ProjectTypeSchema } from '@/types/project'
import type { ApprovalRequest } from '../../../shared/ipc/agent-runtime'
import type { ProjectTaskResult, RunningProjectSummary } from '../../../shared/ipc/project'
import type { ChatWorkspaceResource } from '../../../shared/ipc/llm'
import {
  createLatestRequestGuard,
  getProjectConfigDiff,
  getProjectValidationError,
  projectService,
  startProjectPolling,
} from '@/services/project'
import { analyzeWorkspaceLaunch, type WorkspaceLaunchAnalysis } from '@/services/workspace-launch-assistant'
import ProjectTypeSelector from './ProjectTypeSelector'
import QuickConfigForm from './ProjectConfigForm/QuickConfigForm'
import ProjectLaunchAssistant from './ProjectLaunchAssistant'
import { cardIndexStyle } from '@/components/shared/CardFrame'
import { useI18n } from '@/i18n/useI18n'
import styles from './ProjectSettings.module.css'

// The advanced tab must not pull Monaco into the application's startup graph.
const JsonEditor = lazy(() => import('./ProjectConfigForm/JsonEditor'))

interface ProjectSettingsProps {
  projectPath: string
  workspaceId?: string
  workspaceRoot?: string
  projectRelativePath?: string
  candidateConfig?: LaunchConfig | null
  onSave: (config: LaunchConfig) => void
  onCancel?: () => void
}

/**
 * 项目设置 - 三栏式布局
 * 左：项目类型选择
 * 中：配置表单
 * 右：操作按钮
 */
export function ProjectSettings({
  projectPath,
  workspaceId,
  workspaceRoot,
  projectRelativePath = '',
  candidateConfig = null,
  onSave,
  onCancel,
}: ProjectSettingsProps) {
  const { t } = useI18n('editor')
  const [detection, setDetection] = useState<DetectResult | null>(null)
  const [config, setConfig] = useState<LaunchConfig | null>(null)
  const [baselineConfig, setBaselineConfig] = useState<LaunchConfig | null>(null)
  const [schemas, setSchemas] = useState<ProjectTypeSchema[]>([])
  const [activeView, setActiveView] = useState<'quick' | 'advanced' | 'diff'>(candidateConfig ? 'diff' : 'quick')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pendingApproval, setPendingApproval] = useState<ApprovalRequest | null>(null)
  const [unsavedChanges, setUnsavedChanges] = useState(false)
  const [analysis, setAnalysis] = useState<WorkspaceLaunchAnalysis | null>(null)
  const [analyzing, setAnalyzing] = useState(false)
  const [taskResult, setTaskResult] = useState<ProjectTaskResult | null>(null)
  const [runningProjects, setRunningProjects] = useState<RunningProjectSummary[]>([])
  const [executing, setExecuting] = useState<'test' | 'run' | 'stop' | null>(null)
  const initializationGuardRef = useRef(createLatestRequestGuard())
  const saveGuardRef = useRef(createLatestRequestGuard())
  const applySessionRef = useRef<string | null>(null)
  const approvalUnsubscribeRef = useRef<(() => void) | null>(null)
  const dialogSessionRef = useRef<{ id: string } | null>(null)
  const [workspaceResources, setWorkspaceResources] = useState<ChatWorkspaceResource[]>([])
  const configDiff = useMemo(() => getProjectConfigDiff(baselineConfig, config), [baselineConfig, config])
  const suggestedTestScript = useMemo(() => ['test:unit', 'test', 'verify'].find((name) => detection?.availableScripts?.includes(name)), [detection])

  // 运行配置助手工具面：为该工作面建（或复用）一个 agent 会话，供 launch-config.* 落在工作区根上；
  // 助手 apply 的审批框复用本组件 pendingApproval（与 handleSave 共用）— see run-config-assistant-edit-tools.md
  useEffect(() => {
    let cancelled = false
    const workspaceName = projectPath.split(/[/\\]/).pop() || workspaceId || ''
    void (async () => {
      if (!workspaceId || !workspaceRoot) { setWorkspaceResources([]); return }
      let session = dialogSessionRef.current
      if (!session) {
        session = await window.electron.agentRuntime.createSession({ workspaceId, workspaceRoot })
        if (cancelled) return
        dialogSessionRef.current = session
      }
      setWorkspaceResources([{ workspaceId, workspacePath: workspaceRoot, workspaceName, agentSessionId: session.id }])
    })()
    const unsubscribe = window.electron.agentRuntime.onEvent((event) => {
      if (event.type === 'approval-requested' && event.request.workspaceId === workspaceId) setPendingApproval(event.request)
    })
    return () => { cancelled = true; unsubscribe() }
  }, [workspaceId, workspaceRoot, projectPath])

  // 初始化：检测项目并创建默认配置
  useEffect(() => {
    saveGuardRef.current.cancel()
    setSaving(false)
    const isCurrent = initializationGuardRef.current.begin()
    void initializeSettingsForRequest(isCurrent)
    return () => {
      initializationGuardRef.current.cancel()
      saveGuardRef.current.cancel()
      approvalUnsubscribeRef.current?.()
      approvalUnsubscribeRef.current = null
      const sessionId = applySessionRef.current
      applySessionRef.current = null
      if (sessionId) void window.electron.agentRuntime.cancelSession(sessionId).catch(() => undefined)
    }
  }, [candidateConfig, projectPath])

  useEffect(() => startProjectPolling(async (isCurrent) => {
    try {
      const projects = await projectService.listByWorkspace(projectPath)
      if (isCurrent()) setRunningProjects(projects)
    } catch {
      // Runtime status is best-effort; command failures remain visible in the action handlers.
    }
  }, 2000), [projectPath])

  async function initializeSettingsForRequest(isCurrent: () => boolean) {
    setLoading(true)
    setError(null)

    try {
      // 1. 并行：详细检测项目 + 获取所有 Schema
      const [detectionResult, availableSchemas] = await Promise.all([
        projectService.detectWithDetails(projectPath),
        projectService.schemas(),
      ])
      if (!isCurrent()) return
      setDetection(detectionResult)
      setSchemas(availableSchemas)

      // 2. 尝试读取现有配置
      const existingConfig = await projectService.readConfig(projectPath)
      if (!isCurrent()) return
      setBaselineConfig(existingConfig)

      if (candidateConfig) {
        setConfig(structuredClone(candidateConfig))
        setUnsavedChanges(true)
        setActiveView('diff')
        return
      }

      if (existingConfig) {
        // 如果已有配置是自动检测的，但类型与当前检测不一致，用检测结果更新
        if (
          existingConfig.metadata?.autoDetected &&
          existingConfig.projectType !== detectionResult.type
        ) {
          const updatedConfig = {
            ...existingConfig,
            projectType: detectionResult.type,
            configurations: existingConfig.configurations.map((cfg) => ({
              ...cfg,
              type: detectionResult.type,
            })),
          }
          setConfig(updatedConfig)
          setUnsavedChanges(true)
        } else {
          setConfig(existingConfig)
        }
      } else {
        // 3. 创建默认配置
        const projectName = projectPath.split(/[/\\]/).pop() || 'app'
        const defaultConfig = await projectService.createDefaultConfig(
          projectPath,
          detectionResult.type,
          projectName,
        )
        if (!isCurrent()) return
        setConfig(defaultConfig)
      }
    } catch (err) {
      if (!isCurrent()) return
      setError(err instanceof Error ? err.message : t('editor:project.initFailed'))
    } finally {
      if (isCurrent()) setLoading(false)
    }
  }

  // 处理项目类型切换
  const handleTypeChange = useCallback((newType: ProjectType) => {
    if (!config || !detection) return
    saveGuardRef.current.cancel()
    setSaving(false)

    const updatedConfig: LaunchConfig = {
      ...config,
      projectType: newType,
      configurations: config.configurations.map(cfg => ({
        ...cfg,
        type: newType,
      })),
    }

    setConfig(updatedConfig)
    setUnsavedChanges(true)
  }, [config, detection])

  // 处理配置更改
  const handleConfigChange = useCallback((updates: Partial<LaunchConfig>) => {
    if (!config) return
    saveGuardRef.current.cancel()
    setSaving(false)

    const updatedConfig: LaunchConfig = {
      ...config,
      ...updates,
    }

    setConfig(updatedConfig)
    setUnsavedChanges(true)
  }, [config])

  // 处理 JSON 编辑
  const handleJsonChange = useCallback((jsonString: string) => {
    saveGuardRef.current.cancel()
    setSaving(false)
    try {
      const parsed = JSON.parse(jsonString) as LaunchConfig
      setConfig(parsed)
      setUnsavedChanges(true)
      setError(null)
    } catch (err) {
      setError(t('editor:project.invalidJson', { message: err instanceof Error ? err.message : t('editor:project.unknownError') }))
    }
  }, [t])

  const handleAssistantConfig = useCallback((nextConfig: LaunchConfig, applied?: boolean) => {
    setConfig(structuredClone(nextConfig))
    setError(null)
    if (applied) {
      setBaselineConfig(structuredClone(nextConfig))
      setUnsavedChanges(false)
    } else {
      setUnsavedChanges(true)
      setActiveView('diff')
    }
  }, [])

  const handleAnalyze = useCallback(async (): Promise<WorkspaceLaunchAnalysis | null> => {
    if (!workspaceId || !workspaceRoot) {
      setError(t('editor:project.missingWorkspaceId'))
      return null
    }
    setAnalyzing(true)
    setError(null)
    try {
      const result = await analyzeWorkspaceLaunch({ workspaceId, workspaceRoot, projectRelativePath })
      setAnalysis(result)
      setDetection((current) => current ? {
        ...current,
        type: result.detection.candidates[0]?.type ?? result.detection.type,
        confidence: result.detection.candidates[0]?.confidence ?? result.detection.confidence,
        detectedFeatures: result.detection.candidates[0]?.evidence ?? result.detection.evidence,
        availableScripts: result.detection.availableScripts ?? current.availableScripts,
      } : current)
      if (!baselineConfig && !unsavedChanges) handleAssistantConfig(result.candidateConfig)
      return result
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('editor:project.workspaceAnalysisFailed'))
      return null
    } finally {
      setAnalyzing(false)
    }
  }, [baselineConfig, handleAssistantConfig, projectRelativePath, unsavedChanges, workspaceId, workspaceRoot])

  // 保存配置
  const handleSave = useCallback(async (overrideConfig?: LaunchConfig): Promise<boolean> => {
    const configToSave = overrideConfig ?? config
    if (!configToSave) return false

    const isCurrent = saveGuardRef.current.begin()
    setSaving(true)
    setError(null)

    try {
      // 验证配置
      const validation = await projectService.validateConfig(configToSave)
      if (!isCurrent()) return false

      const validationError = getProjectValidationError(validation)
      if (validationError) throw new Error(validationError)

      if (workspaceId && workspaceRoot) {
        const session = await window.electron.agentRuntime.createSession({ workspaceId, workspaceRoot })
        applySessionRef.current = session.id
        const unsubscribe = window.electron.agentRuntime.onEvent((event) => {
          if (event.type === 'approval-requested' && event.request.sessionId === session.id) {
            setPendingApproval(event.request)
          }
        })
        approvalUnsubscribeRef.current = unsubscribe
        try {
          const targetPath = projectRelativePath
            ? `${projectRelativePath}/.janusX/janusX.launch.json`
            : '.janusX/janusX.launch.json'
          const result = await window.electron.agentRuntime.executeTool({
            sessionId: session.id,
            call: {
              toolName: 'project.apply-config',
              input: { workspaceId, path: projectRelativePath, config: configToSave },
              preview: {
                summary: `Apply launch configuration for ${configToSave.projectName}`,
                paths: [targetPath],
                detail: configDiff.slice(0, 30).map((entry) => `${entry.kind}: ${entry.path}`).join('\n'),
                truncated: configDiff.length > 30,
              },
            },
          })
          if (result.status !== 'completed') throw new Error(result.error || `Configuration apply ${result.status}`)
        } finally {
          unsubscribe()
          if (approvalUnsubscribeRef.current === unsubscribe) approvalUnsubscribeRef.current = null
          setPendingApproval(null)
          if (applySessionRef.current === session.id) applySessionRef.current = null
          await window.electron.agentRuntime.cancelSession(session.id).catch(() => undefined)
        }
      } else {
        await projectService.writeConfig(projectPath, configToSave)
      }
      if (!isCurrent()) return false
      setUnsavedChanges(false)
      setBaselineConfig(configToSave)
      setConfig(configToSave)
      onSave(configToSave)
      return true
    } catch (err) {
      if (!isCurrent()) return false
      setError(err instanceof Error ? err.message : t('editor:project.saveFailed'))
      return false
    } finally {
      if (isCurrent()) setSaving(false)
    }
  }, [config, configDiff, onSave, projectPath, projectRelativePath, workspaceId, workspaceRoot])

  const handleTest = useCallback(async (script?: string) => {
    setExecuting('test')
    setError(null)
    try {
      const result = await projectService.test(projectPath, script ?? suggestedTestScript)
      setTaskResult(result)
      if (result.exitCode !== 0 || result.timedOut) throw new Error(t('editor:project.testNotPassed', {
        command: result.command,
        suffix: result.timedOut ? t('editor:project.testTimeoutSuffix') : t('editor:project.testExitCodeSuffix', { exitCode: result.exitCode }),
      }))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('editor:project.testFailed'))
    } finally {
      setExecuting(null)
    }
  }, [projectPath, suggestedTestScript, t])

  const handleRun = useCallback(async (overrideConfig?: LaunchConfig) => {
    const configToRun = overrideConfig ?? config
    if (!configToRun) return
    if (!overrideConfig && unsavedChanges && !await handleSave()) return
    setExecuting('run')
    setError(null)
    try {
      await projectService.start(projectPath, configToRun.configurations[0]?.name, {
        identity: { workspaceId, scopePath: workspaceRoot ?? projectPath },
      })
      setRunningProjects(await projectService.listByWorkspace(projectPath))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('editor:project.runFailed'))
    } finally {
      setExecuting(null)
    }
  }, [config, handleSave, projectPath, t, unsavedChanges, workspaceId, workspaceRoot])

  const handleStop = useCallback(async () => {
    if (runningProjects.length === 0) return
    setExecuting('stop')
    setError(null)
    try {
      await Promise.all(runningProjects.map((project) => projectService.stop(project.id)))
      setRunningProjects([])
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('editor:project.stopFailed'))
      setRunningProjects(await projectService.listByWorkspace(projectPath).catch(() => []))
    } finally {
      setExecuting(null)
    }
  }, [projectPath, runningProjects, t])

  const resolvePendingApproval = useCallback((approved: boolean) => {
    if (!pendingApproval) return
    void window.electron.agentRuntime.resolveApproval({
      approvalId: pendingApproval.id,
      approved,
      workspaceId: pendingApproval.workspaceId,
      sessionId: pendingApproval.sessionId,
      correlationId: pendingApproval.correlationId,
      toolName: pendingApproval.toolName,
      actionRisk: pendingApproval.actionRisk,
    }).then(() => {
      setPendingApproval(current => current?.id === pendingApproval.id ? null : current)
    }).catch(reason => {
      setError(reason instanceof Error ? reason.message : t('editor:project.saveFailed'))
    })
  }, [pendingApproval, t])

  return <>
    {loading && <span className="sr-only" role="status">{t('editor:project.loadingConfig')}</span>}
    <div className={styles.container} data-refresh-content={loading ? 'pending' : 'ready'}
      aria-busy={loading} {...(loading ? { inert: '' } : {})}>
      <nav className={styles.sidebar} style={cardIndexStyle(0)} aria-label={t('editor:project.navAriaLabel')}>
        <div className={styles.sidebarHeader}>
          <h3>{t('editor:project.runType')}</h3>
          {detection && (
            <span className={styles.confidence}>
              {Math.round(detection.confidence * 100)}%
            </span>
          )}
        </div>

        {detection && (
          <ProjectTypeSelector
            schemas={schemas}
            selectedType={config?.projectType || ProjectType.Unknown}
            detectedType={detection.type}
            onChange={handleTypeChange}
          />
        )}

      </nav>

      <main className={styles.main} style={cardIndexStyle(1)}>
        <div className={styles.contextBar}>
          <div>
            <strong>{config?.projectName || projectPath.split(/[/\\]/).pop()}</strong>
            <span>{detection?.detectedFeatures.join(' · ') || t('editor:project.waitingEvidence')}</span>
          </div>
          <div className={styles.contextMeta}>
            {suggestedTestScript && <code>{suggestedTestScript}</code>}
            {runningProjects.length > 0 && <span className={styles.runningState}>{t('editor:project.processesRunning', { count: runningProjects.length })}</span>}
          </div>
        </div>
        <div className={styles.tabs}>
          <button
            className={`${styles.tab} ${activeView === 'quick' ? styles.tabActive : ''}`}
            onClick={() => setActiveView('quick')}
          >
            {t('editor:project.tabQuick')}
          </button>
          <button
            className={`${styles.tab} ${activeView === 'advanced' ? styles.tabActive : ''}`}
            onClick={() => setActiveView('advanced')}
          >
            {t('editor:project.tabAdvanced')}
          </button>
          {configDiff.length > 0 && (
            <button
              className={`${styles.tab} ${activeView === 'diff' ? styles.tabActive : ''}`}
              onClick={() => setActiveView('diff')}
            >
              {t('editor:project.tabDiff')} <span className={styles.diffCount}>{configDiff.length}</span>
            </button>
          )}
        </div>

        <div className={styles.formContainer}>
          {activeView === 'advanced' ? (
            <Suspense fallback={<div role="status">{t('editor:config.loading')}</div>}>
              <JsonEditor value={JSON.stringify(config, null, 2)} onChange={handleJsonChange} />
            </Suspense>
          ) : activeView === 'diff' ? (
            <div className={styles.diffList} aria-label="Project configuration changes">
              {configDiff.length === 0 ? (
                <div className={styles.diffEmpty}>{t('editor:project.diffEmpty')}</div>
              ) : configDiff.map((entry) => (
                <div key={entry.path} className={styles.diffRow} data-kind={entry.kind}>
                  <div className={styles.diffPath}><span>{entry.kind}</span>{entry.path}</div>
                  {entry.before !== undefined && <div className={styles.diffBefore}>- {entry.before}</div>}
                  {entry.after !== undefined && <div className={styles.diffAfter}>+ {entry.after}</div>}
                </div>
              ))}
            </div>
          ) : loading && !config ? null : (
            <QuickConfigForm
              config={config}
              schema={schemas.find(s => s.type === config?.projectType) || null}
              onChange={handleConfigChange}
            />
          )}
        </div>

        {error && <div className={styles.errorBanner}>{error}</div>}
        {pendingApproval ? (
          <div className={styles.approvalBar}>
            <span>{t('editor:project.approvalRequest')}</span>
            <button onClick={() => resolvePendingApproval(false)}>{t('editor:project.reject')}</button>
            <button onClick={() => resolvePendingApproval(true)} className={styles.approveButton}>{t('editor:project.approve')}</button>
          </div>
        ) : null}

        {taskResult && (
          <details className={styles.taskOutput} open={taskResult.exitCode !== 0}>
            <summary>
              <SquareTerminal size={13} />
              {taskResult.command}
              <span data-success={taskResult.exitCode === 0}>{taskResult.exitCode === 0 ? t('editor:project.testPassed') : t('editor:project.testExited', { exitCode: taskResult.exitCode })}</span>
            </summary>
            <pre>{taskResult.output.slice(-120).join('\n')}</pre>
          </details>
        )}

        <div className={styles.commandBar}>
          <button onClick={() => void handleAnalyze()} disabled={analyzing || executing !== null} title={t('editor:project.analyzeTitle')}>
            <ScanSearch size={14} /> {analyzing ? t('editor:project.analyzing') : t('editor:project.analyze')}
          </button>
          <button onClick={() => void handleTest()} disabled={executing !== null || !suggestedTestScript} title={suggestedTestScript ? t('editor:project.testTitle', { script: suggestedTestScript }) : t('editor:project.testNoScriptTitle')}>
            <TestTube2 size={14} /> {executing === 'test' ? t('editor:project.testing') : t('editor:project.test')}
          </button>
          <span className={styles.commandSpacer} />
          {onCancel && <button onClick={onCancel}>{t('common:action.close')}</button>}
          {runningProjects.length > 0 && (
            <button onClick={() => void handleStop()} disabled={executing !== null} title={t('editor:project.stopTitle')}>
              <Square size={13} /> {executing === 'stop' ? t('editor:project.stopping') : t('editor:project.stop')}
            </button>
          )}
          <button onClick={() => void handleSave()} disabled={!unsavedChanges || saving || executing !== null} title={t('editor:project.saveTitle')}>
            <Save size={14} /> {saving ? t('editor:project.waitingApproval') : t('common:action.save')}
          </button>
          <button className={styles.runButton} onClick={() => void handleRun()} disabled={saving || executing !== null || !config} title={t('editor:project.runTitle')}>
            <Play size={14} /> {executing === 'run' ? t('editor:project.running') : t('editor:project.run')}
          </button>
        </div>
      </main>

      <ProjectLaunchAssistant
        analysis={analysis}
        config={config}
        projectPath={projectRelativePath}
        workspaceResources={workspaceResources}
        busy={analyzing || saving || executing !== null}
        runningProjects={runningProjects}
        style={cardIndexStyle(2)}
        onAnalyze={handleAnalyze}
        onConfig={handleAssistantConfig}
      />
    </div>
  </>
}

export default ProjectSettings
