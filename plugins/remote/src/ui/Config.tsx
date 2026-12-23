import { useEffect, useMemo, useState } from 'react'
import { previewRows } from './diff'
import { Button, Input, Select, Textarea } from '@janusx/ui'
import { Box, Clock3, FileCode2, FilePenLine, Folder, ListChecks, RotateCw, File, FolderOpen } from 'lucide-react'
import { actionName, type PanelProps, type Tab } from './components'
import type { Pending } from '../shared'
import { time, tr } from './i18n'

export function Difference({ edit }: { edit: NonNullable<Pending['edit']> }) {
  const { rows, added, removed } = useMemo(() => previewRows(edit.from, edit.to), [edit.from, edit.to])
  return <div className="diff">
    <div className="spread"><b>{tr('变更预览', 'Review changes')}</b>
      <span className="row mono"><span className="plus">+{added}</span><span className="minus">−{removed}</span></span></div>
    <div className="lines mono" tabIndex={0}>{rows.map(({ index, value, kind }, i) => kind === 'gap'
      ? <div className="gap" key={i}>⋯ {index} {tr('行未更改', 'unchanged lines')}</div>
      : <div className={'line ' + kind} key={i}><i>{index}</i><span>{kind === 'add' ? '+' : kind === 'del' ? '−' : ''}</span><code>{value}</code></div>)}</div>
  </div>
}

export function Review({ state, run, navigate, dirty }: PanelProps & { navigate: (tab: Tab) => void; dirty: boolean }) {
  const proposal = state.pending!
  const { edit, action, container, item } = proposal
  const transfer = action === 'upload' || action === 'download'
  const [picking, setPicking] = useState(false)
  const op = state.history.find(row => row.id === proposal.id)
  const conflict = dirty && op?.actor === 'codex' && !!(edit || item)
  const pick = async () => {
    setPicking(true)
    try { await run('pickTransfer', { id: proposal.id, action }) } finally { setPicking(false) }
  }
  const decide = async (approve: boolean) => {
    if (await run(approve ? 'approve' : 'reject', proposal.id)) navigate('activity')
  }
  return <div className="review">
    {edit && <>
      <div className="row path crumb mono"><Folder />{edit.path}</div>
      <Difference edit={edit} />
    </>}
    {item && !edit && <h2><File />{actionName(action)}</h2>}
    {!item && !edit && <h2><Box />{actionName(action)} · {container?.name}</h2>}
    <section className="scope">
      <h2>{item && edit ? actionName(action) : tr('本次授权范围', 'One-time access')}</h2>
      <p>{op?.actor === 'codex' ? 'Codex' : tr('你', 'You')} · {state.target?.username}@{state.target?.host} · SSH {state.target?.port} · {state.environment || 'Windows'}</p>
      {item && <>
        {!edit && <div className="mono path">{item.root}\{item.path.replaceAll('/', '\\')}</div>}
        {item.destination && <div className="mono path">{action === 'restoreFile' ? tr('从备份恢复', 'Restore from') : '→'} {item.destination}</div>}
        {item.size !== undefined && <small>{item.size.toLocaleString()} B</small>}
        {action === 'trashFile' && <p>{tr('文件将移至同目录的备份。可从本次会话的操作记录中恢复。', 'The file moves to a backup in this folder. Restore it from this session’s activity.')}</p>}
        {action === 'newFile' && <p>{tr('仅新建文件，不会覆盖同名文件。', 'Create only. Existing files will be preserved.')}</p>}
        {transfer && <>
          {item.local && <div className="mono path">{tr('本机', 'Local')} · {item.local}</div>}
          <Button disabled={picking || state.busy} onClick={() => void pick()}><FolderOpen />
            {action === 'upload' ? tr('选择本地文件', 'Choose local file') : tr('选择保存位置', 'Choose save location')}</Button>
          <p>{tr('最多 64 MiB，不覆盖现有文件。请核对文件名和内容后批准。', 'Up to 64 MiB, no overwrites. Verify the file and destination before approving.')}</p>
        </>}
      </>}
      {edit && action !== 'newFile' && <div className="row"><FilePenLine />{tr('备份、替换并复核所选文件', 'Back up, replace and verify the selected file')}</div>}
      {container && <div className="row"><ListChecks />{edit ? tr('核对挂载，校验配置后重载 nginx', 'Verify the mount, test and reload nginx') : actionName(action)}</div>}
      {container && <p className="mono path">{container.name} · {container.image} · {container.id.slice(0, 12)}</p>}
      {edit && !item && <p>{container ? tr('校验或重载失败时尝试恢复原配置。其他文件保持只读。', 'If validation or reload fails, try to restore the original. Other files stay read-only.')
        : tr('仅更新文件，服务不会自动重载。', 'Only the file changes. No automatic service reload.')}</p>}
      {!edit && container && <p>{action === 'start' ? tr('启动可能对外开放已配置的端口。', 'Starting may expose configured ports.')
        : tr('操作将中断此容器的服务和现有连接。', 'This interrupts service and active connections.')}</p>}
      <small className="row"><Clock3 />{time(proposal.expires)} {tr('前有效', 'expiry')}</small>
    </section>
    {conflict && <p className="warn">{tr('你有未保存的草稿。请拒绝本次提议，处理草稿后再提交。', 'Unsaved draft. Reject this proposal and finish your draft before trying again.')}</p>}
    <div className="actionRow bottom">
      <Button disabled={picking} onClick={() => void decide(false)}>{tr('拒绝', 'Reject')}</Button>
      <Button variant="primary" disabled={state.busy || picking || conflict || (transfer && !item?.local)} onClick={() => void decide(true)}>{tr('仅批准本次', 'Approve once')}</Button>
    </div>
  </div>
}

export function ConfigView({ state, run, preferred, onDirty }: PanelProps & {
  preferred: string; onDirty: (changed: boolean) => void
}) {
  const file = state.config
  const [text, setText] = useState(file?.text || '')
  const [path, setPath] = useState(file?.path || '')
  const [reload, setReload] = useState('')
  const changed = !!file && file.text.replace(/\r\n/g, '\n') !== text.replace(/\r\n/g, '\n')
  useEffect(() => onDirty(changed), [changed, onDirty])
  const containers = (state.containers ?? []).filter(c => c.state === 'running')
    .sort((a, b) => Number(b.id === preferred) - Number(a.id === preferred))
  const open = () => { if (!state.busy && path.trim()) void run('open', { path: path.trim(), reloadId: reload || null }) }
  if (!file) return <section className="fileForm">
    <h2><FileCode2 />{tr('打开配置文件', 'Open configuration')}</h2>
    <label>{tr('远程文件的绝对路径', 'Absolute remote path')}
      <Input value={path} autoComplete="off" spellCheck={false} maxLength={360} required onChange={event => setPath(event.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); open() } }}
        placeholder={state.environment ? '/srv/atlas/nginx/nginx.conf' : 'C:\\apps\\nginx\\nginx.conf'} />
    </label>
    <p className="hint">{tr('仅限 UTF-8 配置文件，最大 32 KB。支持 conf、ini、json、yaml、yml、toml 和 properties。', 'UTF-8 files up to 32 KB. Supports conf, ini, json, yaml, yml, toml and properties.')}</p>
    <label>{tr('批准修改后的动作', 'After approval')}
      <Select role="combobox" ariaLabel={tr('联动 nginx 容器', 'Linked nginx container')} value={reload} onChange={setReload}
        options={[{ value: '', label: tr('仅更新文件', 'Update file only') },
          ...containers.map(c => ({ value: c.id, label: tr('校验并重载 nginx', 'Validate and reload nginx') + ' · ' + c.name }))]} />
    </label>
    {reload && <p className="hint">{tr('仅支持挂载到 /etc/nginx/nginx.conf 或 conf.d 下同名文件的配置。批准后会核对容器内外的内容。', 'Supports /etc/nginx/nginx.conf or a matching file in conf.d. Contents are verified after approval.')}</p>}
    <p className="hint">{state.bound ? tr('打开后，当前 Codex 会话可读取此文件。请勿选择含密码或密钥的配置。', 'Opening grants this Codex session read access. Avoid files with secrets.')
      : tr('仅在本面板中预览，请勿打开含密码或密钥的配置。', 'Panel preview only. Avoid files with secrets.')}</p>
    <div className="actionRow"><Button variant="primary" onClick={open} disabled={state.busy || !path.trim()}>{tr('打开文件', 'Open file')}</Button></div>
  </section>
  return <section className="editor">
    <div className="spread"><div className="path mono row"><FileCode2 />{file.path}</div>
      <Button title={tr('重新读取', 'Read again')} aria-label={tr('重新读取', 'Read again')} variant="plain" size="icon"
        disabled={state.busy || changed} onClick={() => void run('read')}><RotateCw /></Button>
    </div>
    <Textarea spellCheck={false} aria-label={tr('配置内容', 'Configuration')} className="mono" value={text} onChange={e => setText(e.target.value)} />
    <small>{file.reloadId ? tr('审批后校验并重载 nginx', 'Validate and reload nginx on approval') : tr('仅更新所选文件', 'Update only this file')}</small>
    <div className="actionRow">
      {changed ? <Button onClick={() => setText(file.text)}>{tr('放弃编辑', 'Discard edits')}</Button> :
        <Button disabled={state.busy} onClick={() => void run('forget')}>{tr('关闭并撤销访问', 'Close and revoke')}</Button>}
      <Button variant="primary" disabled={state.busy || !changed} onClick={() => void run('edit', {
        version: file.version, before: file.text, after: text,
      })}>{tr('预览变更', 'Preview changes')}</Button>
    </div>
  </section>
}
