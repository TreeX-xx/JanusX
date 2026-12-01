import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { History } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import type { RoundtableMeetingEntry } from '../../../../shared/ipc/roundtable'

export function RoundtableHistory({ current, busy, onSelect }: {
  current?: string; busy: boolean; onSelect(id: string): boolean
}) {
  const { t, i18n } = useI18n('janus')
  const id = useId()
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [entries, setEntries] = useState<RoundtableMeetingEntry[] | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const element = panel.current!
    element.popover = 'auto'
    button.current!.popoverTargetElement = element
    const toggle = () => setOpen(element.matches(':popover-open'))
    element.addEventListener('toggle', toggle)
    return () => element.removeEventListener('toggle', toggle)
  }, [])
  useEffect(() => {
    if (!open) return
    let active = true
    setEntries(null)
    setFailed(false)
    void window.electron.roundtable.listMeetings().then(list => { if (active) setEntries(list) })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [open, attempt])
  const date = useMemo(() => new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }), [i18n.language])
  return <div onKeyDownCapture={event => {
    if (event.key === 'Escape' && panel.current?.matches(':popover-open')) {
      event.preventDefault()
      event.stopPropagation()
      panel.current?.hidePopover()
      button.current?.focus()
    }
  }}>
    <button ref={button} type="button" className="rt-head-action" aria-label={t('room.meetingHistory')}
      aria-expanded={open} aria-controls={id}>
      <History size={14} /><span>{t('room.meetingHistory')}</span>
    </button>
    <div ref={panel} id={id} className="rt-archive" role="region" aria-label={t('room.meetingHistory')}>
      {failed ? <div role="alert">{t('room.historyFailed')} <button onClick={() => setAttempt(value => value + 1)}>{t('room.retry')}</button></div>
        : entries?.length ? <ul>{entries.map(entry => <li key={entry.sessionId}>
          <button type="button" disabled={busy} aria-current={current === entry.sessionId || undefined}
            onClick={() => { if (onSelect(entry.sessionId)) panel.current?.hidePopover() }}>
            <strong dir="auto">{entry.topic || t('island.expanded.view.roundtable')}</strong>
            <small>{date.format(entry.updatedAt)}{current === entry.sessionId && ' · ' + t('room.currentMeeting')}</small>
          </button>
        </li>)}</ul> : <p role="status">{t(entries ? 'room.historyEmpty' : 'room.loading')}</p>}
    </div>
  </div>
}
