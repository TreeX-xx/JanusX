// Note: .agents/notes/workbench/appearance/first-run-learning.md owns first-run, progress and replay behavior.
import { Button, ScrollArea } from '@janusx/ui'
import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Check, ChevronRight, Clock3, FolderOpen, Columns2, SquareTerminal, Files, X, History, GitBranch, MessageSquare, PanelsRightBottom, CalendarClock } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { useOnboardingStore } from '@/stores/onboarding'
import { useWorkspaceStore } from '@/stores/workspace'
import { useExperimentalStore } from '@/stores/experimental'
import { useTeamStore } from '@/stores/team'
import { focusWorkspaceFront } from '@/lib/global-tool-entry'
import { INTRO_STEPS } from '@/features/onboarding/model'
import { ModalFrame } from '@/components/shared/ModalFrame'
import { JanusIcon } from '@/components/ui/JanusIcon'
import { IntroTour } from './IntroTour'
import styles from './Onboarding.module.css'

const STEP_ICONS = { workspace: FolderOpen, terminal: SquareTerminal, split: Columns2, files: Files, history: History }
const TOPICS = { ai: MessageSquare, branches: GitBranch, janus: JanusIcon, tools: PanelsRightBottom, automation: CalendarClock }

export function OnboardingHost({ workspaceReady }: { workspaceReady: boolean }) {
  const view = useOnboardingStore(s => s.view)
  const workspaceCount = useWorkspaceStore(s => s.workspaces.length)
  const experimentalLoaded = useExperimentalStore(s => s.loaded)
  const teamCollab = useExperimentalStore(s => s.teamCollab)
  const teamStatus = useTeamStore(s => s.status)
  const tenantCount = useTeamStore(s => s.tenants.length)
  const gateForced = useTeamStore(s => s.gateForced)
  const blocked = gateForced || !experimentalLoaded
    || (teamCollab && (teamStatus === 'unknown' || teamStatus === 'guest' || (teamStatus === 'authed' && tenantCount === 0)))

  useEffect(() => {
    if (workspaceReady && !blocked) useOnboardingStore.getState().initialize(workspaceCount > 0)
  }, [workspaceReady, blocked, workspaceCount])

  if (blocked || view === 'closed') return null
  return view === 'tour' ? <IntroTour /> : <LearningOverview />
}

function LearningOverview() {
  const { t } = useI18n('common')
  const view = useOnboardingStore(s => s.view)
  const intro = useOnboardingStore(s => s.record.intro)
  const rootRef = useRef<HTMLDivElement>(null)
  const welcome = view === 'welcome'
  const finished = view === 'finished'
  const [explore, setExplore] = useState(false)
  const legacy = intro.finished && !intro.outcomes.history
  const start = (restart = false) => {
    focusWorkspaceFront()
    useOnboardingStore.getState().start(restart)
  }
  const title = welcome ? t('common:learning.welcomeTitle')
    : finished ? t('common:learning.finishTitle') : t('common:learning.title')
  const completed = Object.values(intro.outcomes).filter(outcome => outcome === 'done').length
  const skipped = Object.values(intro.outcomes).filter(outcome => outcome === 'skipped').length

  useEffect(() => {
    const trapTab = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return
      const buttons = rootRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
      if (!buttons?.length) return
      const first = buttons[0]
      const last = buttons[buttons.length - 1]
      const outside = !rootRef.current?.contains(document.activeElement)
      if (outside || (event.shiftKey ? document.activeElement === first : document.activeElement === last)) {
        event.preventDefault()
        ;(event.shiftKey ? last : first).focus()
      }
    }
    document.addEventListener('keydown', trapTab)
    return () => document.removeEventListener('keydown', trapTab)
  }, [])

  return (
    <ModalFrame label={title} onClose={() => useOnboardingStore.getState().close()}
      panelClassName={styles.overview} zIndex={10020} focusPanelOnReveal>
      {({ requestClose }) => (
        <div ref={rootRef} className={styles.overviewBody}>
          <header className={styles.overviewHeader}>
            <div className={styles.header}>
              <span className={styles.brand}><JanusIcon size={19} /> JanusX</span>
              <Button variant="ghost" size="icon" aria-label={t('common:action.close')} onClick={requestClose}><X size={16} /></Button>
            </div>
            <h1>{title}</h1>
            <p className={styles.description}>{welcome ? t('common:learning.welcomeBody')
              : finished ? t('common:learning.finishBody') : t('common:learning.centerBody')}</p>
            <div className={styles.switcher}>
              <Button variant="tab" size="small" aria-pressed={!explore} onClick={() => setExplore(false)}>{t('common:learning.introTitle')}</Button>
              <Button variant="tab" size="small" aria-pressed={explore} onClick={() => setExplore(true)}>{t('common:learning.explore')}</Button>
            </div>
          </header>
          <ScrollArea key={String(explore)} className={styles.overviewContent} axis="y" tabIndex={0}>
            {explore ? <ul className={styles.lessons}>
              {Object.entries(TOPICS).map(([topic, Icon]) => (
                <li key={topic}>
                  <span className={styles.lessonIcon}><Icon size={17} /></span>
                  <div><strong>{t(`common:learning.topics.${topic}.title`)}</strong>
                    <p>{t(`common:learning.topics.${topic}.body`)}</p></div>
                </li>
              ))}
            </ul> : <>
              <div className={styles.courseMeta}>
                <span><Clock3 size={13} />{t('common:learning.duration', { total: INTRO_STEPS.length })}</span>
                {intro.completedAt && <span className={styles.success}><Check size={13} />{t('common:learning.previouslyCompleted')}</span>}
              </div>
              <ol className={styles.lessons}>
                {INTRO_STEPS.map((step, index) => {
                  const Icon = STEP_ICONS[step]
                  const outcome = intro.outcomes[step]
                  const current = intro.started && !intro.finished && step === intro.step
                  return <li key={step} aria-current={current ? 'step' : undefined}>
                    <span className={styles.lessonIcon}><Icon size={17} /></span>
                    <div><strong>{t(`common:learning.steps.${step}.title`)}</strong>
                      <p>{t(`common:learning.steps.${step}.summary`)}</p></div>
                    <span className={outcome === 'done' ? styles.success : styles.lessonState}>
                      {outcome === 'done' ? <Check size={16} aria-label={t('common:learning.done')} />
                        : outcome === 'skipped' ? t('common:learning.skipped') : current ? <ChevronRight size={16} /> : String(index + 1).padStart(2, '0')}
                    </span>
                  </li>
                })}
              </ol>
            </>}
          </ScrollArea>
          <footer className={styles.overviewFooter}>
            <span className={styles.hint}>{intro.started ? t('common:learning.summary', { completed, skipped }) : t('common:learning.returnHint')}</span>
            <div className={styles.actions}>
              {(welcome || finished) && <Button variant="ghost" onClick={requestClose}>
                {welcome ? t('common:learning.directUse') : t('common:learning.continueWorking')}
              </Button>}
              {legacy && <Button onClick={() => useOnboardingStore.getState().goTo('history')}>{t('common:learning.tryHistory')}</Button>}
              {!welcome && intro.started && !intro.finished && <Button variant="ghost" onClick={() => start(true)}>{t('common:learning.restart')}</Button>}
              <Button variant="primary" onClick={() => start()}>
                {intro.finished ? t('common:learning.replay') : intro.started ? t('common:learning.resume') : t('common:learning.start')}
                <ArrowRight size={14} />
              </Button>
            </div>
          </footer>
        </div>
      )}
    </ModalFrame>
  )
}
