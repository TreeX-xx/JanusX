import type { ReactNode } from 'react'
import { useI18n } from '@/i18n/useI18n'
import { useThemeStore } from '@/stores/theme'
import { JanusCompanion } from './JanusCompanion'
import './roundtable-topic.css'

export function RoundtableArrival({ phase, children }: {
  phase: 'gathering' | 'ready' | 'starting' | 'restoring'; children?: ReactNode
}) {
  const { t } = useI18n('janus')
  const outfit = useThemeStore(s => s.preferences.janusOutfit)
  const backplateColor = useThemeStore(s => s.preferences.janusBackplateColor)
  const ready = phase === 'ready'
  return <div className="rt-topic-scene" data-phase={phase}>
    {children}
    <div className="rt-topic-layout">
      <div className="rt-seating-map">
        <div className="rt-table-line" aria-hidden="true"><i className="rt-agenda-note" /></div>
        <div className="rt-seat" data-role="host">
          <span className="rt-actor"><JanusCompanion pose="listen" direction={1} outfit={outfit} backplateColor={backplateColor} /></span>
          <span className="rt-dialogue" aria-hidden="true"><i /><i /><i /></span>
          <span className="rt-nameplate">{t('room.roles.host')}</span>
        </div>
        {(['refiner', 'challenger'] as const).map(role =>
          <div key={role} className="rt-seat" data-role={role}>
            <span className="rt-actor"><JanusCompanion pose="read" direction={role === 'refiner' ? 1 : -1} /></span>
            <span className="rt-nameplate">{t('room.roles.' + role)}</span>
          </div>)}
      </div>
      <div className="rt-arrival-caption" aria-live="polite" aria-atomic="true">
        <p aria-hidden={ready}>{t(phase === 'restoring' ? 'room.restoring' : phase === 'starting' ? 'room.starting' : 'room.gathering')}</p>
        <h2 aria-hidden={!ready}>{t('room.topicPrompt')}</h2>
      </div>
    </div>
  </div>
}
