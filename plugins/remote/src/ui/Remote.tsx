import { useEffect, useRef, useState } from 'react'
import { Button, Select, SettingsCheckbox } from '@janusx/ui'
import { Box, ChevronDown, CircleAlert, Clock3, History, Link2, LoaderCircle, LockKeyhole, Monitor, Server, Unplug } from 'lucide-react'
import { Connection } from './Connection'
import { ConfigView, Review } from './Config'
import { DirectoryView } from './Directory'
import { Containers, Overview, Terminal } from './Dashboard'
import { Activity, Dot, type PanelProps, type Run, type Tab } from './components'
import { message, time, tr } from './i18n'
import type { Snapshot } from '../shared'

type Props = { state?: Snapshot; active: boolean; failure: string; run: Run }

function Workbench({ state, run, active, failure }: PanelProps & Pick<Props, 'active' | 'failure'>) {
  const [tab, setTab] = useState<Tab>('overview')
  const [manage, toggle] = useState(false)
  const [live, watch] = useState(false)
  const [selection, choose] = useState('')
  const [preferred, prefer] = useState('')
  const [fileMode, changeMode] = useState<'folder' | 'config'>('folder')
  const [dirty, setDirty] = useState(false)
  const [offlineLog, showHistory] = useState(false)
  const target = state.target
  const ready = state.phase === 'ready' && !!target
  const last = state.history[0]
  const pending = state.pending?.id
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => { body.current?.scrollTo({ top: 0 }) }, [tab, pending, state.document?.path, state.directory?.path, state.directory?.offset])
  const latest = useRef({ state, run })
  useEffect(() => { latest.current = { state, run } }, [state, run])
  useEffect(() => {
    if (!active || !ready || !live || (tab !== 'docker' && tab !== 'overview')) return
    const timer = setInterval(() => {
      const current = latest.current
      if (!current.state.busy && !current.state.pending) void current.run('overview')
    }, 15000)
    return () => clearInterval(timer)
  }, [active, live, ready, tab])
  useEffect(() => {
    if (pending) { setTab('files'); toggle(false) }
  }, [pending])
  useEffect(() => {
    if (!ready) { setTab('overview'); toggle(false); watch(false); choose(''); prefer(''); setDirty(false); changeMode('folder') }
  }, [ready])
  useEffect(() => {
    if (ready && active && tab === 'docker' && !state.containers && state.engine?.available && !state.busy && !state.error) {
      void latest.current.run('list')
    }
  }, [ready, active, tab, state.environment, state.containers, state.engine?.available, state.busy, state.error])
  const error = failure || state.error
  const notice = error && <div role="alert" className="note warn"><CircleAlert />
    <span>{message(error)}</span>
    {failure === 'OFFLINE' && <Button size="small" onClick={() => void run('snapshot')}>{tr('刷新', 'Refresh')}</Button>}
  </div>
  if (!ready) return <div className="page login">
    {notice}
    {!offlineLog ? <Connection state={state} run={run} /> : <Activity state={state} review={() => {}} />}
    {!!state.history.length && !state.busy && <Button variant="plain" className="historyLink"
      onClick={() => showHistory(!offlineLog)}><History />{offlineLog ? tr('返回连接', 'Back to connection') : tr('查看操作记录', 'View activity')}</Button>}
  </div>

  const tabs: [Tab, string][] = [['overview', tr('概览', 'Overview')], ['docker', 'Docker'], ['files', tr('文件', 'Files')],
    ['terminal', tr('终端', 'Terminal')], ['activity', tr('记录', 'Activity')]]
  function navigate(next: Tab) {
    setTab(next)
    toggle(false)
  }
  async function select(env: string) {
    if (env === state.environment || dirty) return
    const next = await run('select', env)
    if (!next) return
    choose(''); prefer(''); toggle(false); changeMode('folder')
    if (next.engine?.available) setTab('docker')
    else setTab('overview')
  }
  const envs = Array.from(new Set(['', ...(state.sample?.distros ?? []), state.environment]))
  const selected = state.containers?.find(c => c.id === selection) ?? state.containers?.[0]
  return <>
    <header className="host">
      <div className="spread">
        <div className="row identity">
          <span className="server"><Server size={20} /><Dot /></span>
          <div className="name">
            <Button variant="plain" className="targetName" aria-expanded={manage} onClick={() => toggle(!manage)}>
              <b>{target.label || state.sample?.hostname || target.host}</b><ChevronDown /></Button>
            <small>{target.host}{target.port === 22 ? '' : ' · ' + target.port} · SSH</small>
          </div>
        </div>
        <span className="row access"><LockKeyhole />{pending ? tr('待审批', 'In review') : tr('变更需审批', 'Approval required')}</span>
      </div>
      {manage && <div className="manage">
        <div className="desc">{target.username} · {state.sample?.hostname} · SSH {target.port}</div>
        {state.directory?.shared && <div className="spread sharedRoot">
          <small className="path">{tr('已共享', 'Shared')} · {state.directory.root}</small>
          <Button size="small" disabled={state.busy || !!pending} onClick={() => void run('shareFolder', false)}>{tr('撤销目录授权', 'Revoke folder')}</Button>
        </div>}
        <div className="spread">
          {state.managed && <Button size="small" disabled={state.busy} onClick={() => void run('bind', !state.bound)}>
            <Link2 />{state.bound ? tr('解除绑定', 'Unbind') : tr('绑定会话', 'Bind session')}</Button>}
          <Button size="small" disabled={state.history.some(op => op.state === 'approved')} onClick={() => void run('disconnect')}>
            <Unplug />{tr('断开连接', 'Disconnect')}</Button>
        </div>
        {state.managed && !state.bound && <p className="hint">{tr('绑定后允许模型查询概览、容器、脱敏日志和选定文件。', 'Binding shares metrics, containers, filtered logs and the selected file with the model.')}</p>}
      </div>}
      <Select role="combobox" className="env" appearance="unstyled" prefix={state.environment ? <Box /> : <Monitor />} ariaLabel={tr('运行环境', 'Environment')}
        value={state.environment || 'windows:'} disabled={state.busy || !!pending || dirty} onChange={v => void select(v === 'windows:' ? '' : v)}
        options={envs.map(env => ({ label: env ? 'WSL / ' + env : 'Windows', value: env || 'windows:', icon: env ? <Box /> : <Monitor /> }))} />
      <nav aria-label={tr('远程工具', 'Remote tools')}>
        {tabs.map(([id, label]) => <Button key={id} variant="plain" className="tab" aria-current={id === tab ? 'page' : undefined}
          onClick={() => navigate(id)}>{label}{id === 'files' && pending && <i />}</Button>)}
      </nav>
    </header>
    <div className="body" ref={body}>
      {notice}
      {pending && tab !== 'files' && <Button className="reviewNotice" onClick={() => navigate('files')}>
        <Clock3 />{tr('有一项变更等待审批', 'One change awaits review')}</Button>}
      {dirty && !pending && tab !== 'files' && <Button className="reviewNotice" onClick={() => navigate('files')}>
        {tr('切换环境前，请先处理文件草稿', 'Review your draft before switching environments')}</Button>}
      {tab === 'overview' && <Overview state={state} run={run} locked={dirty} select={env => void select(env)} />}
      {tab === 'docker' && <Containers state={state} run={run} selected={selected} choose={choose} navigate={navigate}
        openConfig={c => {
          if (!dirty) { prefer(c.id); changeMode('config') }
          navigate('files')
        }} />}
      <div className="filePage" hidden={tab !== 'files'}>
        {pending && <Review key={pending} state={state} run={run} navigate={navigate} dirty={dirty} />}
        <div className="fileSpace" hidden={!!pending}>
          {!state.environment && <div className="row fileMode">
            <Button variant="plain" aria-pressed={fileMode === 'folder'} disabled={dirty || state.busy} onClick={() => changeMode('folder')}>{tr('远程目录', 'Folders')}</Button>
            <Button variant="plain" aria-pressed={fileMode === 'config'} disabled={dirty || state.busy} onClick={() => changeMode('config')}>{tr('配置文件', 'Configuration')}</Button>
          </div>}
          {!state.environment && fileMode === 'folder'
            ? <DirectoryView state={state} run={run} onDirty={setDirty} />
            : <ConfigView key={state.config?.version ?? state.revision} state={state} run={run} preferred={preferred} onDirty={setDirty} />}
        </div>
      </div>
      {tab === 'terminal' && <Terminal state={state} run={run} navigate={navigate} />}
      {tab === 'activity' && <Activity state={state} run={run} review={() => navigate('files')} />}
    </div>
    <footer className="spread">
      <Button variant="plain" className="footStatus" onClick={() => toggle(!manage)}>
        {state.busy ? <LoaderCircle className="spin" /> : <Link2 />}
        {state.busy && last ? tr('操作中', 'Working') : state.bound ? tr('已绑定当前会话', 'Session bound') : tr('仅面板', 'Panel only')}
      </Button>
      {tab === 'overview' || tab === 'docker'
        ? <label className="row live" title={tr('面板可见时，每 15 秒采样 Windows 主机', 'Sample Windows every 15 seconds while visible')}>
          <SettingsCheckbox checked={live} onChange={e => watch(e.target.checked)} />{tr('自动刷新主机', 'Refresh host')} · 15s</label>
        : <span className="row"><Clock3 />{last && time(last.at)}</span>}
    </footer>
  </>
}

export function Remote({ state, run, active, failure }: Props) {
  return <main className="remote">
    {state ? <Workbench state={state} run={run} active={active} failure={failure} />
      : <div className="empty" role="status">{failure ? <>
        <CircleAlert />{message(failure)}<Button onClick={() => void run('snapshot')}>{tr('重新读取', 'Retry')}</Button>
      </> : <LoaderCircle className="spin" />}</div>}
  </main>
}
