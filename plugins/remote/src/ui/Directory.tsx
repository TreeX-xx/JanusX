import { useEffect, useState } from 'react'
import { Button, Input, SettingsCheckbox, Textarea } from '@janusx/ui'
import {
  ArrowLeft, ArrowUp, Check, ChevronRight, Copy, Download, Ellipsis, File, FileImage, FilePlus2, FileSpreadsheet,
  FileText, Folder, FolderOpen, FolderPlus, Link2, Monitor, Pencil, RotateCw, Search, Trash2, Upload, X,
} from 'lucide-react'
import { actionName, type PanelProps } from './components'
import { tr } from './i18n'
import { pageSize, type Directory, type FileAction, type FileEntry } from '../shared'
import { editable, previewable, supported } from '../file-types'
import './directory.css'

type ViewProps = PanelProps & { onDirty: (changed: boolean) => void }
type BrowserProps = ViewProps & { dir: Directory }
type FormAction = 'newFolder' | 'newFile' | 'moveFile' | 'copyFile' | 'upload'
const join = (parent: string, name: string) => parent ? parent + '/' + name : name
const size = (n: number) => n < 1024 ? n + ' B' : n < 1048576 ? +(n / 1024).toFixed(1) + ' KiB' : +(n / 1048576).toFixed(1) + ' MiB'

function entryIcon(entry: FileEntry) {
  if (entry.folder) return <Folder />
  if (/\.(gif|png|jpe?g|webp)$/i.test(entry.name)) return <FileImage />
  if (/\.(csv|xlsx|xls|tsv)$/i.test(entry.name)) return <FileSpreadsheet />
  if (editable.test(entry.name) || /\.(docx|log)$/i.test(entry.name)) return <FileText />
  return <File />
}
function FolderChooser({ state, run }: PanelProps) {
  const [path, setPath] = useState('')
  const open = () => { if (path.trim() && !state.busy) void run('folder', path.trim()) }
  return <section className="chooseFolder">
    <h2>{tr('浏览远程文件', 'Browse remote files')}</h2>
    <Button className="place" variant="plain" aria-label={tr('打开远程桌面目录', 'Open remote desktop folder')}
      disabled={state.busy} onClick={() => void run('folder', '')}>
      <span className="placeIcon"><Monitor /></span>
      <span><b>{tr('远程桌面目录', 'Remote desktop folder')}</b><small>{state.target?.username} · Windows</small></span>
      <ChevronRight />
    </Button>
    <label>{tr('或输入文件夹的绝对路径', 'Or enter a folder path')}
      <span className="row">
        <Input value={path} placeholder="C:\Projects\Atlas" autoComplete="off" maxLength={220}
          onChange={e => setPath(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) open() }} />
        <Button disabled={state.busy || !path.trim()} onClick={open}><FolderOpen />{tr('打开', 'Open')}</Button>
      </span>
    </label>
    <p className="hint">{tr('默认仅你可见。打开目录后，可单独授权当前 Codex 会话查看文件。', 'Private by default. You can share a folder with this Codex session after opening it.')}</p>
  </section>
}

function Preview({ state, dir, run, onDirty }: BrowserProps) {
  const doc = state.document!
  const [text, setText] = useState(doc.text)
  const dirty = doc.editable && text.replace(/\r\n/g, '\n') !== doc.text.replace(/\r\n/g, '\n')
  useEffect(() => { onDirty(dirty); return () => onDirty(false) }, [dirty, onDirty])
  const close = () => void run('closeDocument')
  const change = (action: FileAction) => void run('fileChange', {
    folderId: dir.id, path: doc.path, action, ...(action === 'editFile' ? { version: doc.version, text } : {}),
  })
  return <section className="editor document">
    <div className="spread">
      <Button variant="plain" size="icon" title={tr('返回目录', 'Back to folder')} aria-label={tr('返回目录', 'Back to folder')}
        disabled={dirty || state.busy} onClick={close}><ArrowLeft /></Button>
      <b className="path">{doc.path}</b><small>{size(doc.size)}</small>
    </div>
    {doc.image ? <img className="photo" src={'data:' + doc.image.mimeType + ';base64,' + doc.image.data} alt={doc.path} />
      : doc.editable ? <Textarea className="mono" aria-label={tr('文件内容', 'File contents')} spellCheck={false}
        value={text} onChange={e => setText(e.target.value)} />
        : <pre className="mono readPreview" tabIndex={0}>{doc.text || tr('没有可显示的文字', 'No text to display')}</pre>}
    <small>{doc.limited ? tr('仅显示部分内容', 'Partial preview') : doc.kind === 'office'
      ? tr('只读文本预览，不运行宏或公式', 'Text only. Macros and formulas are disabled.')
      : doc.editable ? tr('UTF-8 · 修改后将显示差异', 'UTF-8 · Preview the diff before saving') : tr('只读预览', 'Read-only preview')}</small>
    <div className="actionRow">
      {dirty ? <>
        <Button onClick={() => setText(doc.text)}>{tr('放弃编辑', 'Discard edits')}</Button>
        <Button variant="primary" disabled={state.busy} onClick={() => change('editFile')}>{tr('预览变更', 'Preview changes')}</Button>
      </> : <>
        <Button disabled={state.busy} onClick={close}>{tr('返回目录', 'Back to folder')}</Button>
        <Button disabled={state.busy || !state.sftp} onClick={() => change('download')}><Download />{tr('下载', 'Download')}</Button>
      </>}
    </div>
  </section>
}

function Browser({ state, run, dir, onDirty }: BrowserProps) {
  const [filter, setFilter] = useState(dir.filter)
  const [recursive, setRecursive] = useState(dir.recursive)
  const [selected, select] = useState('')
  const [form, setForm] = useState<FormAction>()
  const [submission, setSubmission] = useState('')
  const [name, setName] = useState('')
  const [content, setContent] = useState('')
  const [confirm, setConfirm] = useState(false)
  const busy = state.busy
  const folderId = dir.id
  const parent = dir.path.split('/').slice(0, -1).join('/')
  const path = (child: string) => join(dir.path, child)
  const open = (next: string, offset = 0, query = '', deep = false) => {
    if (!busy) void run('directory', { folderId, path: next, offset, filter: query, recursive: deep && !!query.trim() })
  }
  useEffect(() => {
    setFilter(dir.filter); setRecursive(dir.recursive); select('')
  }, [dir.path, dir.offset, dir.filter, dir.recursive])
  useEffect(() => { onDirty(!!form); return () => onDirty(false) }, [form, onDirty])
  useEffect(() => {
    if (!submission) return
    const op = state.history.find(row => row.id === submission)
    if (op?.state === 'pending' || op?.state === 'approved') return
    if (op?.state === 'completed') { setForm(undefined); select(''); setContent('') }
    setSubmission('')
  }, [submission, state.history])
  const change = (action: FileAction, target: string) => void run('fileChange', { folderId, path: target, action })
  const start = (action: FormAction) => {
    setForm(action)
    setName(action === 'moveFile' || action === 'copyFile' ? path(selected) : '')
    setContent('')
  }
  const target = form === 'moveFile' || form === 'copyFile'
  const submit = async () => {
    if (!form || !name.trim() || busy) return
    const next = await run('fileChange', { folderId, action: form, path: target ? path(selected) : path(name.trim()),
      ...(target ? { destination: name.trim() } : {}), ...(form === 'newFile' ? { text: content } : {}) })
    if (next?.pending) setSubmission(next.pending.id)
  }

  if (form) return <section className="fileForm createForm">
    <h2>{actionName(form)}</h2>
    <p className="mono path">{dir.root}{target ? ' / ' + path(selected) : dir.path ? ' / ' + dir.path : ''}</p>
    <label>{target ? tr('目标路径，相对于已打开的根目录', 'Destination relative to the root') :
      form === 'upload' ? tr('远程文件名，含扩展名', 'Remote filename with extension') : tr('名称', 'Name')}
      <Input autoFocus maxLength={255} value={name} onChange={e => setName(e.target.value)}
        placeholder={form === 'newFolder' ? 'Archive' : target ? 'Archive/notes.txt' : 'notes.txt'} />
    </label>
    {form === 'newFile' && <label>{tr('文件内容', 'File contents')}
      <Textarea className="mono" value={content} onChange={e => setContent(e.target.value)} spellCheck={false} />
    </label>}
    <p className="hint">{form === 'upload'
      ? tr('下一步选择本地文件。单个文件最大 64 MiB，不覆盖已有文件。', 'Choose a local file next. Up to 64 MiB. No overwrites.')
      : tr('目标必须位于当前目录授权范围内，同名文件不会被覆盖。', 'Stay within the open folder. Existing files will be preserved.')}</p>
    <div className="actionRow"><Button onClick={() => setForm(undefined)}>{tr('取消', 'Cancel')}</Button>
      <Button variant="primary" disabled={busy || !name.trim()} onClick={() => void submit()}>{tr('预览变更', 'Preview changes')}</Button></div>
  </section>

  const last = Math.min(dir.offset + pageSize, dir.total)
  return <section className="browser">
    <div className="spread folderTitle">
      <FolderOpen /><b className="mono path">{dir.root}</b>
      <Button title={tr('关闭目录并撤销授权', 'Close folder and revoke')} aria-label={tr('关闭目录并撤销授权', 'Close folder and revoke')}
        size="icon" variant="plain" disabled={busy} onClick={() => void run('closeFolder')}><X /></Button>
    </div>
    {state.bound && <div className="accessBar">
      <div className="spread"><span className="row"><Link2 />{dir.shared ? tr('已共享给当前 Codex', 'Shared with this Codex session') : tr('仅你可见', 'Private')}</span>
        <Button size="small" disabled={busy} onClick={() => dir.shared ? void run('shareFolder', false) : setConfirm(!confirm)}>
          {dir.shared ? tr('撤销授权', 'Revoke') : tr('共享给 Codex', 'Share with Codex')}</Button>
      </div>
      {confirm && !dir.shared && <>
        <p className="hint">{tr('当前会话可以读取此目录和子目录中支持的文件，内容可能进入模型记录。每次写入仍需你批准。', 'This session can read supported files in this folder and subfolders. Contents may enter model history. Each change needs approval.')}</p>
        <div className="actionRow"><Button size="small" onClick={() => setConfirm(false)}>{tr('取消', 'Cancel')}</Button>
          <Button size="small" variant="primary" disabled={busy} onClick={() => void run('shareFolder', true)}><Check />{tr('确认共享目录', 'Confirm sharing')}</Button></div>
      </>}
    </div>}
    {!state.sftp && <p className="hint">{tr('SFTP 不可用，可浏览目录并查看小文件。', 'SFTP unavailable. Browse folders and small files only.')}</p>}
    <div className="row breadcrumbs">
      <Button size="icon" variant="plain" disabled={busy || !dir.path} title={tr('上一级', 'Up one level')} aria-label={tr('上一级', 'Up one level')}
        onClick={() => open(parent)}><ArrowUp /></Button>
      <Button variant="plain" disabled={busy} onClick={() => open('')}>{tr('根目录', 'Root')}</Button>
      {dir.path && <><ChevronRight /><b className="path">{dir.path}</b></>}
      <Button variant="plain" size="icon" title={tr('刷新目录', 'Refresh folder')} aria-label={tr('刷新目录', 'Refresh folder')}
        disabled={busy} onClick={() => open(dir.path, dir.offset, dir.filter, dir.recursive)}><RotateCw /></Button>
    </div>
    <div className="row fileTools">
      <div className="row searchFile">
        <Input value={filter} maxLength={128} aria-label={tr('筛选文件名', 'Filter filenames')} placeholder={tr('筛选文件名', 'Filter filenames')}
          onChange={e => setFilter(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) open(dir.path, 0, filter, recursive) }} />
        <Button size="icon" variant="plain" title={tr('筛选', 'Filter')} aria-label={tr('筛选', 'Filter')} disabled={busy}
          onClick={() => open(dir.path, 0, filter, recursive)}><Search /></Button>
      </div>
      {([['newFolder', FolderPlus], ['newFile', FilePlus2], ['upload', Upload]] as const).map(([action, Icon]) =>
        <Button key={action} size="icon" variant="plain" title={actionName(action)} aria-label={actionName(action)}
          disabled={busy || (action === 'upload' && !state.sftp)} onClick={() => start(action)}><Icon /></Button>)}
    </div>
    {(filter || dir.filter) && <div className="spread searchOptions">
      <label className="row opt">
        <SettingsCheckbox checked={recursive} disabled={busy} onChange={e => {
          setRecursive(e.target.checked)
          if (filter.trim()) open(dir.path, 0, filter, e.target.checked)
        }} />{tr('包含子目录', 'Search subfolders')}
      </label>
      <Button variant="plain" size="small" disabled={busy} onClick={() => {
        setFilter(''); setRecursive(false); if (dir.filter) open(dir.path)
      }}>{tr('清除', 'Clear')}</Button>
    </div>}
    {dir.limited && <p className="hint">{tr('仅列出部分匹配项，请缩小搜索范围。', 'Partial search results. Narrow the folder or name.')}</p>}
    <div className="entries">
      {dir.entries.map(e => {
        const name = e.name
        const canPreview = e.folder || previewable(name)
        const active = name === selected
        return <div key={name} className="entry" data-selected={active || undefined}>
          <div className="row">
            <Button variant="plain" className="openEntry" disabled={busy || !canPreview} title={name} aria-label={name}
              onClick={() => e.folder ? open(path(name)) : void run('document', { folderId, path: path(name) })}>
              {entryIcon(e)}<span>{name}</span>
            </Button>
            <small className="fileDate">{new Date(e.modified).toLocaleDateString()}</small>
            {e.folder ? <small className="folderEnd"><ChevronRight /></small> : <small>{size(e.size)}</small>}
            {!e.folder && <Button variant="plain" size="icon" aria-expanded={active} title={tr('文件操作', 'File actions')}
              aria-label={tr('文件操作', 'File actions') + ' · ' + name} disabled={busy || !supported(name)}
              onClick={() => select(active ? '' : name)}><Ellipsis /></Button>}
          </div>
          {active && <div className="row entryTools">
            <Button size="small" variant="plain" disabled={busy || !state.sftp} onClick={() => change('download', path(name))}><Download />{tr('下载', 'Download')}</Button>
            <Button size="small" variant="plain" disabled={busy} onClick={() => start('copyFile')}><Copy />{tr('复制', 'Copy')}</Button>
            <Button size="small" variant="plain" disabled={busy} onClick={() => start('moveFile')}><Pencil />{tr('移动 / 重命名', 'Move / rename')}</Button>
            <Button size="small" variant="plain" disabled={busy} onClick={() => change('trashFile', path(name))}><Trash2 />{tr('移除', 'Remove')}</Button>
          </div>}
        </div>
      })}
      {!dir.entries.length && <p className="empty"><Folder />{tr('此页没有可显示的文件', 'No visible items on this page')}</p>}
    </div>
    <div className="spread pager"><small>{dir.total ? Math.min(dir.offset + 1, last) + '–' + last + ' / ' + dir.total : '0'}
      {dir.skipped > 0 && tr(' · 已过滤受限项', ' · Restricted items hidden')}</small>
      {dir.offset > 0 && <Button variant="plain" size="small" disabled={busy} onClick={() => open(dir.path, Math.max(0, dir.offset - pageSize), dir.filter)}>{tr('上一页', 'Previous')}</Button>}
      {last < dir.total && <Button variant="plain" size="small" disabled={busy} onClick={() => open(dir.path, last, dir.filter)}>{tr('下一页', 'Next')}</Button>}
    </div>
  </section>
}

export function DirectoryView(props: ViewProps) {
  const { directory, document } = props.state
  if (!directory) return <FolderChooser {...props} />
  if (document) return <Preview key={document.path + document.version} {...props} dir={directory} />
  return <Browser key={directory.id} {...props} dir={directory} />
}
