// Note: .agents/notes/workbench/conversation/module.md
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Button } from '@janusx/ui'
import { useTranslation } from 'react-i18next'
import { CodeXml, Eye, Minus, Plus } from 'lucide-react'
import { getThemeDefinition } from '../../../../shared/theme/registry'
import { useThemeStore } from '@/stores/theme'
import { InlineChart, parseChart } from './InlineChart'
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
  const dark = useThemeStore(s => getThemeDefinition(s.theme).base === 'dark')
  const [code, setCode] = useState(false)
  const [zoom, setZoom] = useState(100)
  const [result, setResult] = useState<string | null>()
  const tooLarge = source.length > (kind === 'mermaid' ? 50_000 : 100_000)
  const chart = useMemo(() => kind === 'chart' && !tooLarge ? parseChart(source) : null, [kind, source, tooLarge])

  useEffect(() => {
    if (tooLarge || kind === 'chart') return
    let active = true
    const render = kind === 'mermaid' ? diagramImage : htmlDocument
    render(source, dark).then(value => { if (active) setResult(value) }, () => { if (active) setResult(null) })
    return () => { active = false }
  }, [kind, source, dark, tooLarge])

  const failed = tooLarge || (kind === 'chart' ? !chart : result === null)
  const label = kind === 'chart' ? t('inline.chart') : kind === 'html' ? t('inline.html') : 'Mermaid'
  return <section className={styles.preview} data-inline-preview={kind} aria-label={label}>
    <div className={styles.bar}>
      <span>{label}</span>
      {!failed && <>
        {kind === 'mermaid' && !code && result && <>
          <Button variant="plain" size="small" aria-label={t('inline.smaller')} disabled={zoom <= 50} onClick={() => setZoom(zoom - 25)}><Minus size={14} /></Button>
          <Button variant="plain" size="small" aria-label={t('inline.reset')} onClick={() => setZoom(100)}>{zoom}%</Button>
          <Button variant="plain" size="small" aria-label={t('inline.larger')} disabled={zoom >= 400} onClick={() => setZoom(zoom + 25)}><Plus size={14} /></Button>
        </>}
        <Button variant="plain" size="small" onClick={() => setCode(!code)}>
          {code ? <Eye size={14} /> : <CodeXml size={14} />}{code ? t('inline.preview') : t('inline.code')}
        </Button>
      </>}
    </div>
    {failed && <div role="status" className={styles.notice}>{t(tooLarge ? 'inline.large' : 'inline.invalid')}</div>}
    {failed || code ? children : chart ? <InlineChart chart={chart} /> : !result
      ? <div role="status" className={styles.notice}>{t('inline.loading')}</div>
      : kind === 'html'
        ? <iframe className={styles.frame} sandbox="" title={label} referrerPolicy="no-referrer" srcDoc={result} />
        : <div className={styles.diagram} tabIndex={0}>
          <img alt={label} src={result} style={{ width: zoom + '%', maxWidth: 'none' }} onError={() => setResult(null)} />
        </div>}
  </section>
}
