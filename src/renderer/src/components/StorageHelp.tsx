import { useId } from 'react'
import { Button } from '@janusx/ui'
import { CircleHelp } from 'lucide-react'
import { ThemedTooltip } from './ui/ThemedTooltip'
import styles from './WorkspaceStoragePanel.module.css'

/** Storage explanations stay available on hover, keyboard focus and to screen readers. */
export function StorageHelp({ label, paragraphs }: { label: string; paragraphs: string[] }) {
  const descriptionId = useId()
  return <>
    <ThemedTooltip placement="bottom" variant="panel" openOnClick label={
      <div className={styles.helpContent}>{paragraphs.map(paragraph => <p key={paragraph}>{paragraph}</p>)}</div>
    }>
      <Button variant="plain" className={styles.helpButton} aria-label={label} aria-describedby={descriptionId}>
        <CircleHelp size={14} strokeWidth={1.6} aria-hidden="true" />
      </Button>
    </ThemedTooltip>
    <span id={descriptionId} className={styles.screenReaderOnly}>{paragraphs.join('\n\n')}</span>
  </>
}
