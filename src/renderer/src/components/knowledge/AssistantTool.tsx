import { useId } from 'react'
import { useAppStore } from '@/stores/app'
import { useAssistantStore } from '@/stores/assistant'
import { useExperimentalStore } from '@/stores/experimental'
import { useI18n } from '@/i18n/useI18n'
import { UserPersonaTool } from './UserPersonaTool'
import { MemoryReviewTool } from './MemoryReviewTool'
import styles from './AssistantTool.module.css'
import surface from './MemorySurface.module.css'

// assistant sections share the session tab pattern — see weave:knowledge-provenance
export function AssistantTool({ active }: {
  active: boolean; workspaceId: string | null; workspacePath: string | null
}) {
  const { t } = useI18n('knowledge')
  const tabId = useId()
  const personal = useExperimentalStore(s => s.persona)
  const { section: chosen, setSection, setWorkbenchDomain } = useAssistantStore()
  const section = chosen === 'engineering' ? 'personal' : chosen
  const sections = ['personal', 'review'] as const
  if (!personal) return null
  return <section className={styles.root} aria-label={t('knowledge:assistant.title')}>
    <nav className={styles.tabs} role="tablist" aria-label={t('knowledge:assistant.sections')}>
      {sections.map((item, index) =>
        <button key={item} type="button" role="tab" id={`${tabId}-${item}`} aria-controls={`${tabId}-panel`}
          aria-selected={section === item} tabIndex={section === item ? 0 : -1} onClick={() => setSection(item)}
          onKeyDown={event => {
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? sections.length - 1
              : event.key === 'ArrowRight' ? (index + 1) % sections.length
                : event.key === 'ArrowLeft' ? (index + sections.length - 1) % sections.length : -1
            if (next < 0) return
            event.preventDefault()
            setSection(sections[next]!)
            document.getElementById(`${tabId}-${sections[next]}`)?.focus()
          }}>{t(`knowledge:assistant.${item}`)}</button>)}
    </nav>
    <div key={section} role="tabpanel" id={`${tabId}-panel`} aria-labelledby={`${tabId}-${section}`} className={`${styles.content} ${surface.enter}`}>
      {section === 'personal' && <UserPersonaTool active={active} onOpenReview={() => setSection('review')} />}
      {section === 'review' && <MemoryReviewTool active={active} domain="user" showAutomation={false} />}
    </div>
    <button className={styles.open} type="button" onClick={() => {
      setWorkbenchDomain('personal')
      useAppStore.getState().setActiveWorkbench('knowledge')
    }}>{t('knowledge:assistant.open')}</button>
  </section>
}
