import type { OpenFile, Terminal } from '@/types'
import { getVisibleSplitTerminalIds, type WorkspacePaneNode } from '@/lib/workspace-pane'

export const INTRO_STEPS = ['workspace', 'terminal', 'split', 'files', 'history'] as const
export type IntroStep = typeof INTRO_STEPS[number]
export type StepOutcome = 'done' | 'skipped'

export interface IntroProgress {
  started: boolean
  step: IntroStep
  outcomes: Partial<Record<IntroStep, StepOutcome>>
  finished: boolean
  /** Kept when replaying: a new attempt never erases a prior completion. */
  completedAt: string | null
}

export interface LearningRecord {
  version: 1
  introduced: boolean
  intro: IntroProgress
}

export function emptyLearningRecord(): LearningRecord {
  return {
    version: 1,
    introduced: false,
    intro: { started: false, step: 'workspace', outcomes: {}, finished: false, completedAt: null },
  }
}

/** Stored data is untrusted; unknown versions/steps never make the guide unusable. */
export function parseLearningRecord(raw: string | null): LearningRecord {
  const fallback = emptyLearningRecord()
  try {
    const value = JSON.parse(raw ?? 'null')
    if (value?.version !== 1) return fallback
    const progress = value.intro
    const outcomes: IntroProgress['outcomes'] = {}
    for (const step of INTRO_STEPS) {
      const outcome = progress?.outcomes?.[step]
      if (outcome === 'done' || outcome === 'skipped') outcomes[step] = outcome
    }
    return {
      version: 1,
      introduced: value.introduced === true,
      intro: {
        started: progress?.started === true,
        step: INTRO_STEPS.includes(progress?.step) ? progress.step : 'workspace',
        outcomes,
        // The original v1 course ended at files. Keep its result and offer the new lesson separately.
        finished: progress?.finished === true && INTRO_STEPS.every(step =>
          outcomes[step] || (step === 'history' && progress.step === 'files')),
        completedAt: typeof progress?.completedAt === 'string' && Number.isFinite(Date.parse(progress.completedAt))
          ? progress.completedAt : null,
      },
    }
  } catch {
    return fallback
  }
}

export function advanceIntro(progress: IntroProgress, outcome: StepOutcome, now: string): IntroProgress {
  const outcomes = { ...progress.outcomes, [progress.step]: outcome }
  const index = INTRO_STEPS.indexOf(progress.step)
  const finished = index === INTRO_STEPS.length - 1
  const complete = finished && INTRO_STEPS.every(step => outcomes[step] === 'done')
  return {
    ...progress,
    outcomes,
    step: INTRO_STEPS[Math.min(index + 1, INTRO_STEPS.length - 1)],
    finished,
    completedAt: progress.completedAt ?? (complete ? now : null),
  }
}

export interface IntroFacts {
  workspaceId: string | null
  scopePath: string | null
  worktreePaths?: string[]
  historyVisible?: boolean
  terminals: Terminal[]
  paneTree: WorkspacePaneNode | null
  editorVisible: boolean
  file: OpenFile | undefined
  viewedFile?: { filePath: string; workspacePath: string } | null
}

export function liveIntroTerminals(facts: IntroFacts): Terminal[] {
  if (!facts.scopePath) return []
  const inScope = matchCheckout(facts.scopePath, facts.worktreePaths)
  return facts.terminals.filter(terminal => terminal.workspaceId === facts.workspaceId
    && typeof terminal.pid === 'number' && terminal.pid > 0 && terminal.status !== 'error'
    && terminal.cwd && inScope(terminal.cwd))
}

function normalizedPath(path: string): string {
  const value = path.replace(/\\/g, '/').replace(/\/+$/, '')
  return /^[a-z]:\//i.test(value) || value.startsWith('//') ? value.toLowerCase() : value
}

// A nested checkout can be inside the main checkout. Match the most specific root.
function matchCheckout(scopePath: string, worktreePaths: string[] = []) {
  const scope = normalizedPath(scopePath)
  const nested = worktreePaths.map(normalizedPath).filter(path => path.startsWith(`${scope}/`))
  return (path: string) => {
    const value = normalizedPath(path)
    return (value === scope || value.startsWith(`${scope}/`))
      && !nested.some(root => value === root || value.startsWith(`${root}/`))
  }
}

export function isIntroStepSatisfied(step: IntroStep, facts: IntroFacts): boolean {
  if (step === 'history') return facts.historyVisible === true
  if (!facts.workspaceId || !facts.scopePath) return false
  if (step === 'workspace') return true
  if (step === 'terminal') return liveIntroTerminals(facts).length > 0
  if (step === 'split') {
    const visible = getVisibleSplitTerminalIds(facts.paneTree)
    return liveIntroTerminals(facts).filter(terminal => visible.has(terminal.id)).length >= 2
  }
  const inScope = matchCheckout(facts.scopePath, facts.worktreePaths)
  const viewed = facts.viewedFile
  if (viewed && normalizedPath(viewed.workspacePath) === normalizedPath(facts.scopePath)
    && inScope(viewed.filePath)) return true
  const file = facts.file
  if (!facts.editorVisible || !file || file.isLoading || file.error || file.viewType === 'binary') return false
  return inScope(file.absolutePath)
}
