// weave:workbench-conversation
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Button } from '@janusx/ui'
import { useTranslation } from 'react-i18next'
import { CodeXml, Eye, Play } from 'lucide-react'
import { useThemeDefinition } from '@/stores/theme'
import { InteractiveHtml } from './InteractiveHtml'
import { InlineChart, parseChart } from './InlineChart'
import { useConversationImagePreview } from '../ConversationImagePreview'
import { DiagramView } from './DiagramView'
import { diagramImage } from './diagram-image'
import { htmlDocument } from './inline-preview'
import styles from './InlinePreview.module.css'

type Kind = 'mermaid' | 'chart' | 'html'

export function InlinePreview({ kind, source, children }: {
  kind: Kind
  source: string
  children: ReactNode
}) {
  const { t } = useTranslation('terminal')
  const theme = useThemeDefinition()
  const [code, setCode] = useState(false)
  const [running, setRunning] = useState(false)
  const { open, preview } = useConversationImagePreview()
  const [result, setResult] = useState<string | null>()
  const tooLarge = source.length > (kind === 'mermaid' ? 50_000 : 100_000)
  const chart = useMemo(() => kind === 'chart' && !tooLarge ? parseChart(source) : null, [kind, source, tooLarge])

  useEffect(() => {
    if (tooLarge || kind === 'chart') return
    let active = true
    const rendering = kind === 'mermaid' ? diagramImage(source, theme) : htmlDocument(source, theme.base === 'dark')
    rendering.then(value => { if (active) setResult(value) }, () => { if (active) setResult(null) })
    return () => { active = false }
  }, [kind, source, theme, tooLarge])

  const failed = tooLarge || (kind === 'chart' ? !chart : result === null)
  const label = kind === 'chart' ? t('inline.chart') : kind === 'html' ? t('inline.html') : 'Mermaid'
  const toggle = <Button variant="plain" size="small" onClick={() => setCode(!code)}>
    {code ? <Eye size={14} /> : <CodeXml size={14} />}{code ? t('inline.preview') : t('inline.code')}
  </Button>
  if (kind === 'html' && running) return <div data-inline-preview="html">
    <div hidden={code}><InteractiveHtml source={source} title={label} actions={toggle} /></div>
    {code && <div className={styles.preview}><div className={styles.bar}><span>{label}</span>{toggle}</div>{children}</div>}
  </div>
  if (kind === 'mermaid' && result && !failed) return <section className={styles.preview} data-inline-preview={kind} aria-label={label}>
    <div hidden={code}>
      <DiagramView src={result} onOpen={trigger => open(result, label, trigger, 'diagram')} onError={() => setResult(null)}>
        {toggle}
      </DiagramView>
    </div>
    {code && <><div className={styles.bar}><span>{label}</span>{toggle}</div>{children}</>}
    {preview}
  </section>
  return <section className={styles.preview} data-inline-preview={kind} aria-label={label}>
    <div className={styles.bar}>
      <span>{label}</span>
      {kind === 'html' && !failed && !code && <Button variant="plain" size="small" onClick={() => setRunning(true)}>
        <Play size={14} />{t('common:action.runHtml')}
      </Button>}
      {!failed && toggle}
    </div>
    {failed && <div role="status" className={styles.notice}>{t(tooLarge ? 'inline.large' : 'inline.invalid')}</div>}
    {failed || code ? children : chart ? <InlineChart chart={chart} /> : !result
      ? <div role="status" className={styles.notice}>{t('inline.loading')}</div>
      : <iframe className={styles.frame} sandbox="" title={label} referrerPolicy="no-referrer" srcDoc={result} />}
  </section>
}
