import { useState } from 'react'
import { Button, Input } from '@janusx/ui'
import { Box, FileCode2, Folder, Info, Logs, MoreHorizontal, RotateCw, Search, ShieldCheck, SquareTerminal, TriangleAlert } from 'lucide-react'
import type { Container, ContainerAction, Snapshot } from '../shared'
import { actionName, Dot, type PanelProps, type Tab } from './components'
import { message, time, tr } from './i18n'

function Plot({ values }: { values: (number | null)[] }) {
  if (values.length === 1) return <div className="single" aria-hidden="true">
    {values[0] !== null && <div style={{ width: Math.min(100, Math.max(0, values[0])) + '%' }} />}
  </div>
  const points = values.flatMap((v, index) => v === null ? [] : [[
    2 + index * 217 / (values.length - 1), 40 - Math.min(100, Math.max(0, v)) * .36,
  ]])
  if (!points.length) return null
  const last = points[points.length - 1]
  return <svg className="plot" viewBox="0 0 222 44" preserveAspectRatio="none" aria-hidden="true">
    <path d="M0 41H221" stroke="var(--line)" strokeDasharray="2 4" />
    <polyline points={points.map(pair => pair.join(',')).join(' ')} fill="none" stroke="currentColor"
      strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    <circle cx={last[0]} cy={last[1]} r={2} fill="var(--ink)" />
  </svg>
}

function Metrics({ state }: { state: Snapshot }) {
  const sample = state.sample
  if (!sample) return null
  const gb = (mb: number) => Number((mb / 1024).toFixed(1))
  return <><div className="stats" aria-label={tr('Windows 主机采样', 'Windows host metrics')}>
    <div><div className="spread"><small>CPU</small>
      <b>{sample.cpu === null ? '—' : Math.round(sample.cpu) + '%'}</b></div>
      <Plot values={state.samples.map(s => s.cpu)} /></div>
    <div><div className="spread"><small>{tr('内存', 'Memory')}</small>
      <b>{sample.totalMB && sample.freeMB !== null ? <>{gb(sample.totalMB - sample.freeMB)} <small>/ {gb(sample.totalMB)} GB</small></> : '—'}</b></div>
      <Plot values={state.samples.map(s => s.memory)} /></div>
  </div>
    <div className="sampleTime spread"><small>{tr('Windows 主机', 'Windows host')}</small><small>{time(sample.at)}</small></div>
  </>
}

export function Overview({ state, run, select, locked }: PanelProps & { select: (env: string) => void; locked: boolean }) {
  const { sample, engine } = state
  const others = ['', ...(sample?.distros ?? [])].filter(env => env !== state.environment)
  return <>
    <Metrics state={state} />
    <div className="spread">
      <h2>{tr('连接状态', 'Connection status')}</h2>
      <Button size="icon" variant="plain" disabled={state.busy} aria-label={tr('刷新概览', 'Refresh overview')} onClick={() => void run('overview')}><RotateCw /></Button>
    </div>
    <div className="check spread"><span className="row"><SquareTerminal />SSH</span><span className="row muted"><Dot />{tr('已连接', 'Connected')}</span></div>
    <div className="check spread"><span className="row"><Folder />SFTP</span><span className="row muted"><Dot running={!!state.sftp} />{state.sftp ? tr('可用', 'Available') : tr('不可用', 'Unavailable')}</span></div>
    <div className="check spread"><span className="row"><Box />Docker</span>
      {engine?.available ? <span className="row muted"><Dot />{engine.version}</span>
        : <span className="row warn"><TriangleAlert />{tr('引擎不可用', 'Engine unavailable')}</span>}</div>
    {engine?.error && <div className="note"><Info />{message(engine.error)}</div>}
    {engine?.endpoint && <p className="mono desc">{engine.endpoint}</p>}
    {others.length > 0 && <>
      <h2>{tr('其他运行环境', 'Other environments')}</h2>
      {others.map(env => <div className="spread check" key={env}>
        <span className="row"><Box />{env ? 'WSL / ' + env : 'Windows'}</span>
        <span className="row muted"><Dot />{tr('运行中', 'Running')}
          <Button size="small" disabled={locked || state.busy || !!state.pending} onClick={() => select(env)}>{tr('切换', 'Switch')}</Button></span>
      </div>)}
    </>}
    <div className="desc">{sample?.hostname} · {sample?.system || 'Windows'}</div>
  </>
}

export function Containers({ state, run, navigate, selected, choose, openConfig }: PanelProps & {
  navigate: (tab: Tab) => void; selected?: Container; choose: (id: string) => void; openConfig: (c: Container) => void
}) {
  const [filter, setFilter] = useState('')
  const [search, show] = useState(false)
  const [menu, toggle] = useState('')
  const rows = state.containers?.filter(c => (c.name + ' ' + c.image).toLowerCase().includes(filter.trim().toLowerCase()))
  const target = rows?.find(row => selected?.id === row.id) ?? rows?.[0]
  const operate = async (id: string, action: ContainerAction) => {
    toggle('')
    const result = await run('operate', { id, action })
    if (result?.pending) navigate('files')
  }
  return <>
    <Metrics state={state} />
    <div className="spread sectionTitle">
      <h2>{tr('容器', 'Containers')}<small>{state.containers?.length ?? ''}</small></h2>
      <div className="row tools">
        <Button size="icon" variant="plain" aria-label={tr('搜索容器', 'Filter containers')} aria-pressed={search}
          onClick={() => { show(!search); setFilter('') }}><Search /></Button>
        <Button size="icon" variant="plain" aria-label={tr('刷新容器', 'Refresh containers')} disabled={state.busy}
          onClick={() => void run('list')}><RotateCw /></Button>
      </div>
    </div>
    {search && <Input autoFocus type="search" value={filter} aria-label={tr('名称或镜像', 'Name or image')}
      placeholder={tr('按名称或镜像筛选', 'Filter by name or image')} onChange={event => setFilter(event.target.value)} />}
    {!rows?.length ? <div className="empty"><Box />{state.busy ? tr('正在查询…', 'Reading…')
      : state.engine?.error ? message(state.engine.error) : rows ? tr('没有匹配的容器', 'No matching containers') : tr('刷新以读取容器', 'Refresh to list containers')}</div> : <>
      <div className="grid labels"><span>{tr('名称', 'Name')}</span><span>{tr('镜像', 'Image')}</span><span>{tr('状态', 'Status')}</span></div>
      <div className="dockerRows">{rows.map(c => {
        const running = c.state === 'running'
        const actions: ContainerAction[] = running ? ['restart', 'stop'] : ['created', 'exited'].includes(c.state) ? ['start'] : []
        return <section className="containerRow" key={c.id} data-active={c.id === target?.id}>
          <Button variant="plain" className="grid" aria-pressed={c.id === target?.id} onClick={() => { choose(c.id); toggle('') }}>
            <span className="row" title={c.name}><Box /><b>{c.name}</b></span>
            <span className="mono" title={c.image}>{c.image}</span>
            <span className="row" title={c.status}><Dot running={running} />{running ? tr('运行中', 'Running') :
              c.state === 'exited' ? tr('已停止', 'Stopped') : c.state}</span>
          </Button>
          <Button size="icon" variant="plain" className="more" aria-label={tr('管理 ', 'Manage ') + c.name} aria-expanded={menu === c.id}
            disabled={!actions.length || !!state.pending || state.busy} onClick={() => { choose(c.id); toggle(menu === c.id ? '' : c.id) }}><MoreHorizontal /></Button>
          {menu === c.id && <div className="row rowActions">
            {actions.map(action => <Button key={action} size="small" onClick={() => void operate(c.id, action)}>
              {actionName(action)}</Button>)}
          </div>}
        </section>
      })}</div>
    </>}
    {target && <div className="spread detail">
      <div className="name"><b>{target.name}</b><small className="mono" title={target.ports}>
        {target.ports.replaceAll('0.0.0.0:', '').replaceAll('->', ' → ') || tr('无映射端口', 'No published ports')}</small></div>
      <div className="row">
        <Button disabled={state.busy} onClick={async () => {
          choose(target.id)
          if (await run('logs', { id: target.id, lines: 50 })) navigate('terminal')
        }}><Logs />{tr('查看日志', 'Logs')}</Button>
        <Button variant="primary" disabled={state.busy || !!state.pending} onClick={() => openConfig(target)}>
          <FileCode2 />{tr('配置文件', 'Config')}</Button>
      </div>
    </div>}
  </>
}

export function Terminal({ state, run, navigate }: PanelProps & { navigate: (tab: Tab) => void }) {
  const log = state.log
  if (!log) return <div className="empty"><Logs />{tr('选择容器后查看只读日志。', 'Select a container to read its logs.')}
    <Button onClick={() => navigate('docker')}>{tr('选择容器', 'Choose container')}</Button></div>
  return <>
    <div className="spread sectionTitle"><h2><Box />{log.name}<small>{tr('容器日志', 'Logs')}</small></h2>
      <Button size="icon" variant="plain" aria-label={tr('刷新日志', 'Refresh logs')} disabled={state.busy}
        onClick={() => void run('logs', { id: log.id, lines: log.lines })}><RotateCw /></Button>
    </div>
    <div className="term mono">
      <div>$ docker logs --timestamps --tail {log.lines} {log.name}</div>
      {log.text ? log.text.split(/\r?\n/).map((line, i) =>
        <div className={/\b[45]\d\d\b|error|exception/i.test(line) ? 'hit' : ''} key={i}>{line}</div>) : tr('暂无输出', 'No output')}
    </div>
    <div className="spread desc"><span className="row"><ShieldCheck />{tr('已过滤常见敏感字段', 'Common secrets filtered')}</span>
      <span>{log.limited && tr('已截断 · ', 'Truncated · ')}{time(log.at)}</span></div>
    <div className="actionRow bottom"><Button variant="primary" onClick={() => navigate('files')}>
      <FileCode2 />{tr('查看配置文件', 'View configuration')}</Button></div>
  </>
}
