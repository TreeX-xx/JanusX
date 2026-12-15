// .agents/notes/plugins/plugin-platform-design.md
import { useEffect, useRef, useState } from 'react'
import { Maximize, Minus, Plus, CodeXml, ScanLine, MessagesSquare, FilePenLine, Workflow } from 'lucide-react'
import { Button, Textarea } from '@janusx/ui'
import type { PluginDraft } from '@janusx/plugin-sdk'
import { mount, type PageProps } from '../../shared/workspace-page'
import { diagramSource, renderDiagram } from './diagram'
import './view.css'

type Translate = PageProps['t']
const origin = { scale: 1, x: 0, y: 0 }
function Canvas({ text, t }: { text: string; t: Translate }) {
  const [image, setImage] = useState(''), [error, setError] = useState('')
  const [camera, setCamera] = useState(origin)
  const drag = useRef<{ id: number; x: number; y: number }>()
  const dark = getComputedStyle(document.documentElement).getPropertyValue('--theme-color-scheme').trim() === 'dark'
  useEffect(() => {
    let current = true
    const timer = setTimeout(() => {
      void renderDiagram(text, dark).then(src => {
        if (current) { setImage(src); setError('') }
      }, cause => {
        if (!current) return
        setImage('')
        setError(String(cause?.message ?? cause).slice(0, 600))
      })
    }, 240)
    return () => { current = false; clearTimeout(timer) }
  }, [text, dark])
  function zoom(factor: number) {
    setCamera(prev => {
      const scale = Math.min(8, Math.max(0.25, prev.scale * factor))
      return { scale, x: prev.x * scale / prev.scale, y: prev.y * scale / prev.scale }
    })
  }
  const fit = t('适应画布', 'Fit to canvas')
  return <section className="canvas" aria-label={t('图表预览', 'Diagram preview')}>
    <div className="viewport" onWheel={e => zoom(e.deltaY < 0 ? 1.12 : 1 / 1.12)}
      onDoubleClick={() => setCamera(origin)}
      onPointerDown={e => {
        if (!image || e.button !== 0) return
        drag.current = { id: e.pointerId, x: e.clientX - camera.x, y: e.clientY - camera.y }
        e.currentTarget.setPointerCapture(e.pointerId)
      }} onLostPointerCapture={() => { drag.current = undefined }}
      onPointerMove={e => {
        const p = drag.current
        if (p?.id === e.pointerId) setCamera({ ...camera, x: e.clientX - p.x, y: e.clientY - p.y })
      }}>
      {image ? <img alt={t('Mermaid 图表', 'Mermaid diagram')} src={image} draggable={false}
        style={{ transform: 'translate(' + camera.x + 'px,' + camera.y + 'px) scale(' + camera.scale + ')' }} />
        : <div className="diagnostic" role="status">
          {error === 'large' ? t('图表超过 50,000 字符，请拆分后预览。', 'Split diagrams longer than 50,000 characters.')
            : error === 'empty' ? t('输入 Mermaid 源码开始预览', 'Enter Mermaid source to preview')
              : error ? <><strong>{t('请检查 Mermaid 语法', 'Check Mermaid syntax')}</strong><pre>{error}</pre></> : t('正在绘制…', 'Rendering…')}
        </div>}
    </div>
    {image && <div className="zoom">
      <Button variant="plain" aria-label={t('缩小', 'Zoom out')} onClick={() => zoom(0.8)}><Minus /></Button>
      <Button variant="plain" title={fit} onClick={() => setCamera(origin)}>{Math.round(camera.scale * 100)}%</Button>
      <Button variant="plain" aria-label={t('放大', 'Zoom in')} onClick={() => zoom(1.25)}><Plus /></Button>
      <Button variant="plain" title={fit} aria-label={fit} onClick={() => setCamera(origin)}><Maximize /></Button>
    </div>}
  </section>
}

function Diagram({ api, t }: PageProps) {
  const [source, setSource] = useState(''), [file, setFile] = useState('')
  const [draft, setDraft] = useState<PluginDraft>(), [editing, setEditing] = useState(true)
  const [ready, setReady] = useState(false), [status, setStatus] = useState(''), [busy, setBusy] = useState(false)
  const editor = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    let current = true
    async function load() {
      const { document } = await api.workspace.getContext()
      if (document) {
        const value = document.draftSession ? await api.documents.readDraft() : await api.documents.readText()
        if (!current) return
        setFile(document.path); setSource(value.text)
        if ('revision' in value) setDraft(value)
      } else if (current) setSource(t(
        'flowchart TD\n    A([收到需求]) --> B{方案确认？}\n    B -->|是| C[开发与测试]\n    B -->|否| D[修改方案]\n    D --> B\n    C --> E([交付])',
        'flowchart TD\n    A([Brief]) --> B{Approved?}\n    B -->|Yes| C[Build and test]\n    B -->|No| D[Revise]\n    D --> B\n    C --> E([Ship])'))
      if (current) setReady(true)
    }
    void load().catch(() => { if (current) setStatus(t('无法读取文档，请检查编辑器中的更改后重新打开。', 'Review pending edits and reopen the file.')) })
    return () => { current = false }
  }, [api])
  async function submit() {
    if (!draft) return
    setBusy(true)
    try {
      setDraft(await api.documents.updateDraft({ text: source, expectedRevision: draft.revision }))
      setStatus(t('已交给编辑器，请在宿主中保存。', 'Draft updated. Save in the host editor.'))
    } catch { setStatus(t('未提交。请保留源码并检查编辑器的最新版本。', 'Draft rejected. Keep your source and review the latest version.')) }
    finally { setBusy(false) }
  }
  const code = diagramSource(source)
  async function handoff() {
    setStatus('')
    try {
      await api.workspace.proposeTerminal({ text: t('请参考以下 Mermaid 图表。', 'Use this Mermaid diagram as reference.') + '\n\n```mermaid\n' + code + '\n```' })
    } catch { setStatus(t('无法创建草稿，请检查项目与源码长度。', 'Check the project and source length.')) }
  }
  if (!ready) return <p role="status">{status || t('正在载入…', 'Loading…')}</p>
  return <main className="diagram">
    <header><Workflow /><strong title={file}>{file.split('/').pop() || 'Mermaid'}</strong>
      <Button aria-pressed={editing} onClick={() => setEditing(!editing)}>{editing ? <ScanLine /> : <CodeXml />}{editing ? t('仅预览', 'Preview') : t('源码', 'Source')}</Button>
      {draft && <Button disabled={busy || source === draft.text} onClick={() => void submit()}><FilePenLine />{t('提交草稿', 'Apply draft')}</Button>}
      <Button variant="primary" disabled={!code || code.length > 31_800} onClick={() => void handoff()}><MessagesSquare />{t('带入会话', 'Use in chat')}</Button>
    </header>
    <div className="split">
      {editing && <section className="source">
        <div><label htmlFor="source">{t('源码', 'Source')}</label>
          <span>{!file ? t('临时画布', 'Scratchpad') : !draft ? t('只读', 'Read only') : source !== draft.text ? t('未提交', 'Unapplied') : t('编辑器草稿', 'Editor draft')}</span>
          <Button variant="plain" onClick={() => editor.current?.select()}>{t('全选源码', 'Select all')}</Button></div>
        <Textarea id="source" ref={editor} spellCheck={false} wrap="off" value={source} readOnly={busy || Boolean(file && !draft)}
          onChange={e => { setSource(e.target.value); setStatus('') }} />
      </section>}
      <Canvas text={source} t={t} />
    </div>
    {(status || draft?.externalChanged || code.length > 31_800) && <footer role="status">{draft?.externalChanged
      ? t('磁盘文件已更改，请在编辑器中检查冲突。', 'File changed on disk. Review in the editor.')
      : status || t('源码过长，无法带入会话。', 'Source too long for a chat draft.')}</footer>}
  </main>
}
mount(Diagram)
