// weave:agent-superagent-worker-results
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, PanelsTopLeft } from 'lucide-react'
import { Button, ScrollArea } from '@janusx/ui'
import { useSuperAgentUIStore } from '@/stores/superagent-ui'
import { ThemedTooltip } from '../ui/ThemedTooltip'
import { currentReport, groupTitle, type BoardGroup, type BoardItem } from './workerBoard'
import type { useConversationBoard } from './SuperAgentBoard'
import { RecordLink, RecordName, RecordPanel } from './RecordPanel'
import { SavedResult } from './WorkerResult'
import styles from './SuperAgentHistory.module.css'

export function FoldedWorkers({ board, id, dismiss }: {
  board: ReturnType<typeof useConversationBoard>; id: string; dismiss(): void
}) {
  const { t } = useTranslation('janus')
  const { cards, shelfButton } = board
  const [selected, select] = useState<string>()
  const item = cards.archive.find(row => row.id === selected)
  const report = item?.view && currentReport(item.view)
  const owner = (row: BoardItem) => board.allGroups.find(group => (group.flow || group.plan) && group.items.includes(row))
  const sections = new Map<BoardGroup | undefined, BoardItem[]>()
  for (const row of cards.archive) {
    const group = owner(row)
    if (!sections.has(group)) sections.set(group, [])
    sections.get(group)!.push(row)
  }
  const close = () => {
    dismiss()
    requestAnimationFrame(() => shelfButton.current?.focus({ preventScroll: true }))
  }
  const put = (rows: BoardItem[]) => {
    dismiss()
    cards.restore(...rows)
    board.show(owner(rows[0])?.id ?? cards.id, rows[0].id)
  }
  return <RecordPanel kind="folded" id={id} trigger={shelfButton} title={item?.title ?? t('board.foldedHere')}
    selected={item?.id} back={item ? () => select(undefined) : undefined} close={close} dismiss={dismiss}>
    <div className={styles.body}>
      <ScrollArea axis="y" className={styles.list}>
        {[...sections].map(([group, rows]) => <section key={group?.id ?? 'parallel'}>
          <div className={styles.foldedGroup}>
            <h3>{group ? groupTitle(group, t('board.title')) : t('board.independent')}</h3>
            {rows.length > 1 && <Button variant="plain" data-restore-group="" onClick={() => put(rows)}>
              {t('board.restoreGroup')}
            </Button>}
          </div>
          {rows.map(row => <div key={row.id} className={styles.foldedRow}>
            <Button variant="plain" className={styles.row} data-read-folded={row.id} onClick={() => select(row.id)} title={row.title}>
              <RecordName title={row.title} unread={!cards.read(row)} />
              <span className={styles.status} data-tone="done">
                <Check size={15} role="img" aria-label={t('board.state.done')} />
              </span>
            </Button>
            <ThemedTooltip label={t('board.restoreCard')}>
              <Button variant="plain" data-put-back={item ? undefined : row.id} aria-label={t('board.putBack', { title:row.title })} onClick={() => put([row])}>
                <PanelsTopLeft size={16} aria-hidden="true" />
              </Button>
            </ThemedTooltip>
          </div>)}
        </section>)}
      </ScrollArea>
      {item && <ScrollArea axis="y" className={styles.reader} key={item.id}>
        <div className={styles.detail}>
          {report ? <SavedResult report={report} markRead replyFirst workspacePath={item.view?.detail.work.environmentSelection?.path} />
            : <p>{t('board.noSavedOutput')}</p>}
        </div>
      </ScrollArea>}
    </div>
    {item ? <Button variant="plain" className={styles.all} data-put-back={item.id} onClick={() => put([item])}>
      {t('board.restoreCard')}<PanelsTopLeft size={16} />
    </Button> : <RecordLink onClick={() => {
      dismiss()
      useSuperAgentUIStore.setState({ historyOpen:true, workFocus:null })
    }}>{t('orchestration.records')}</RecordLink>}
  </RecordPanel>
}
