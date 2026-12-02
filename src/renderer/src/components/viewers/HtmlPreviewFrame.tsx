import { ElementPickerControl } from '../browser/ElementPickerControl'
import type { PickedElement } from '../../../../shared/element-picker'
import { readFileViewState, saveFileViewState } from '@/lib/file-view-state'
import { Button, ScrollArea, Select } from '@janusx/ui'
import { useEffect, useRef, useState } from 'react'
import { RefreshCw, Settings2, Braces } from 'lucide-react'
import { ViewerAction, ViewerToolbar } from './ViewerToolbar'
import { ToolbarMenu } from './ToolbarMenu'
import { useI18n } from '@/i18n/useI18n'
import { parseRuntimeResource } from '../../../../shared/workspace-runtime'
import { dirnameOfAbsolutePath } from '@/lib/local-asset-resolver'
import { useResolvedHtmlSrcDoc } from './local-asset'
import { useHtmlPreviewDocument } from './useHtmlPreviewDocument'

interface HtmlPreviewFrameProps {
  content: string
  workspacePath?: string
  documentPath?: string
  useDocumentDirectory?: boolean
  scriptsEnabled?: boolean
  title?: string
  controlsTarget?: HTMLElement | null
  onPicked?: (element: PickedElement) => void
  onToggleScripts?: () => void
}

export function HtmlPreviewFrame({ content, workspacePath, documentPath, useDocumentDirectory, scriptsEnabled = true, title, controlsTarget, onToggleScripts, onPicked }: HtmlPreviewFrameProps) {
  const { t } = useI18n('editor')
  const [frameName] = useState(() => crypto.randomUUID())
  const [viewport, setViewport] = useState(() => readFileViewState(documentPath).viewport ?? '1280x800')
  const [zoom, setZoom] = useState(() => readFileViewState(documentPath).zoom ?? 'fit')
  const [reload, setReload] = useState(0)
  const [size, setSize] = useState({ width: 1, height: 1 })
  const viewportRef = useRef<HTMLDivElement>(null)
  const documentDir = dirnameOfAbsolutePath(documentPath)
  const resourceRoot = useDocumentDirectory ? documentDir : workspacePath
  const optionsRef = useRef<HTMLDivElement>(null)
  const { url, error, pending, refresh } = useHtmlPreviewDocument(content, resourceRoot, documentPath)
  const fallback = useResolvedHtmlSrcDoc(url || pending ? '' : content, { workspacePath: resourceRoot, documentDir })
  useEffect(() => {
    const element = viewportRef.current
    if (!element) return
    const resize = () => {
      const width = element.clientWidth, height = element.clientHeight
      setSize(current => current.width === width && current.height === height ? current : { width, height })
    }
    const observer = new ResizeObserver(resize)
    observer.observe(element)
    resize()
    return () => observer.disconnect()
  }, [])
  const responsive = viewport === 'responsive'
  const [width, height] = viewport.split('x').map(Number)
  const fitScale = responsive ? 1 : Math.max(0.01, Math.min(1, (size.width - 24) / width, (size.height - 24) / height))
  const scale = responsive || zoom === 'fit' ? fitScale : Number(zoom) / 100
  const stageSize = responsive ? { width: '100%', height: '100%' } : {
    width: Math.max(size.width, Math.ceil(width * scale) + 24),
    height: Math.max(size.height, Math.ceil(height * scale) + 24),
  }
  const paperSize = responsive ? stageSize : { width: Math.ceil(width * scale), height: Math.ceil(height * scale) }
  const frame = <iframe
    key={`${scriptsEnabled}:${reload}`}
    data-preview-frame=""
    name={'janusx-preview-' + frameName}
    src={url}
    srcDoc={url ? undefined : fallback}
    sandbox={[url ? 'allow-same-origin' : '', scriptsEnabled ? 'allow-scripts allow-forms allow-modals allow-popups' : ''].filter(Boolean).join(' ')}
    referrerPolicy="same-origin"
    title={title ?? t('editor:htmlViewer.iframeTitle')}
    className="border-0"
    style={responsive
      ? { display: 'block', background: 'var(--preview-paper)', width: '100%', height: '100%' }
      : { position: 'absolute', left: 0, top: 0, width, height, transform: `scale(${scale})`, transformOrigin: 'top left', background: 'var(--preview-paper)' }}
  />
  return <div className="flex h-full min-h-0 min-w-0 flex-col" data-html-preview>
    <ViewerToolbar target={controlsTarget}>
      <ViewerAction size="small" className="viewer-zoom" disabled={responsive}
        label={t('editor:htmlViewer.fitWindow')}
        onClick={() => { setZoom('fit'); saveFileViewState(documentPath, { zoom: 'fit' }) }}>{Math.round(scale * 100)}%</ViewerAction>
      <ViewerAction label={t('editor:htmlViewer.reload')}
        disabled={pending} onClick={() => { if (resourceRoot && documentPath) refresh(); else setReload(value => value + 1) }}><RefreshCw size={15} aria-hidden="true" /></ViewerAction>
      <ElementPickerControl
        source={{kind:'preview',frameName,documentPath,previewUrl:url}} disabled={pending || (!url && !fallback)} onPicked={onPicked} />
      <ToolbarMenu label={t('editor:htmlViewer.options')} icon={Settings2}>
        <div ref={optionsRef} className="viewer-options">
          <div className="viewer-option">{t('editor:htmlViewer.viewport')}
            <Select role="combobox" ariaLabel={t('editor:htmlViewer.viewport')} value={viewport}
              getPortalContainer={() => optionsRef.current}
              options={[{ value: 'responsive', label: t('editor:htmlViewer.responsive') },
                ...['1280x800', '1440x900', '1920x1080', '390x844'].map(value => ({ value, label: value.replace('x', ' × ') }))]}
              onChange={value => { setViewport(value); saveFileViewState(documentPath, { viewport: value }) }} />
          </div>
          <div className="viewer-option">{t('editor:htmlViewer.zoom')}
            <Select role="combobox" ariaLabel={t('editor:htmlViewer.zoom')} value={zoom} disabled={responsive}
              getPortalContainer={() => optionsRef.current}
              options={[{ value: 'fit', label: t('editor:htmlViewer.fitWindow') + ' (' + Math.round(fitScale * 100) + '%)' },
                ...[50, 75, 100, 125, 150].map(value => ({ value: String(value), label: value + '%' }))]}
              onChange={value => { setZoom(value); saveFileViewState(documentPath, { zoom: value }) }} />
          </div>
        </div>
        {onToggleScripts && <button type="button" aria-pressed={scriptsEnabled} onClick={onToggleScripts}>
          <Braces size={15} />{t(scriptsEnabled ? 'editor:htmlViewer.disableScripts' : 'editor:htmlViewer.enableScripts')}
        </button>}
      </ToolbarMenu>
    </ViewerToolbar>
    {error && <div role="status" className="viewer-resource-status">
      {t(error === 'update' ? 'editor:htmlViewer.draftUnavailable' : error === 'outside' ? 'editor:htmlViewer.outsideWorkspace' : 'editor:htmlViewer.resourcesUnavailable')}
      {error === 'outside' && !useDocumentDirectory && documentDir && !parseRuntimeResource(documentPath) && !parseRuntimeResource(workspacePath) &&
        <Button size="small" onClick={() => saveFileViewState(documentPath, { useDocumentDirectory: true })}>{t('editor:htmlViewer.useDirectory')}</Button>}
    </div>}
    <ScrollArea ref={viewportRef} data-html-viewport className="min-h-0 min-w-0 flex-1" style={{ overflow: responsive ? 'hidden' : undefined, background: 'var(--shell-void)' }}>
      {pending ? <div role="status" className="flex h-full items-center justify-center text-xs" style={{ color: 'var(--shell-muted)' }}>{t('editor:product.startingPreview')}</div> : <div style={{ ...stageSize, display: 'grid', placeItems: 'center' }}>
        <div style={{ ...paperSize, position: 'relative', overflow: 'hidden', boxShadow: responsive ? undefined : '0 1px 8px var(--preview-shadow)' }}>{frame}</div>
      </div>}
    </ScrollArea>
  </div>
}
