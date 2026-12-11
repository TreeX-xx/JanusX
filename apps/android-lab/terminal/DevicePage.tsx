import { useState } from 'react'
import { ArrowRight, Camera, Check, Circle, Clipboard, Laptop, Link2, QrCode, RefreshCw, ScanLine, Smartphone, Unplug, Wifi } from 'lucide-react'
import type { ConnectionPhase, Dispatch, WorkbenchState } from './workbench-state'

const titles: Record<ConnectionPhase, string> = {
  idle: '连接电脑', signal: '正在连接电脑', direct: '正在建立直连', pending: '等待电脑批准',
  online: '已连接电脑', offline: '连接已断开', expired: '配对码已过期', denied: '电脑已拒绝申请',
  revoked: '电脑已撤销授权', timeout: '连接超时', camera: '相机不可用', error: '连接失败',
}

function LinkDiagram({ phase }: { phase: ConnectionPhase }) {
  const Mark = phase === 'idle' ? QrCode : phase === 'online' ? Check : Link2
  return <div className="link-diagram" aria-hidden="true">
    <span className="computer"><Laptop size={92} strokeWidth={1.1} /><Mark size={23} /></span>
    <span className="wire"><i /><Link2 size={15} /><i /></span>
    <Smartphone size={48} strokeWidth={1.3} />
  </div>
}

export function DevicePage({ state, act, paste, onPaste }: {
  state: WorkbenchState; act: Dispatch; paste: boolean; onPaste(value: boolean): void
}) {
  const [payload, setPayload] = useState('')
  const { phase } = state
  const step = ['signal', 'direct', 'pending'].indexOf(phase)
  const description: Partial<Record<ConnectionPhase, string>> = {
    idle: state.lanOnly ? '在同一局域网内连接运行 JanusX 的电脑。' : '使用电脑生成的配对码，连接运行 JanusX 的电脑。',
    signal: '正在联系电脑的信令服务。', direct: '信令已连通，正在建立 UDP 数据通道。',
    pending: '请在电脑的「手机远程」面板批准这台 Android 设备。', online: '电脑已授权，可以进入工作区。',
  }
  const help = paste ? '粘贴电脑生成的 JanusX 配对 JSON。' : description[phase]
  return <section className="device-page">
    <h1>{paste ? '粘贴配对信息' : titles[phase]}</h1>
    <p className="context"><Wifi size={15} />{state.lanOnly ? '局域网连接' : '远程连接'}</p>
    {help && <p className="description">{help}</p>}
    {state.notice && <p className="notice" role="status">{state.notice}</p>}
    {paste ? <form onSubmit={e => { e.preventDefault(); if (payload.trim()) act('pair', payload.trim()) }}>
      <label className="field">配对 JSON<input autoFocus type="password" maxLength={8193} autoComplete="off" spellCheck={false}
        placeholder="在此粘贴配对信息" value={payload} onChange={e => setPayload(e.target.value)} /></label>
      <button className="primary" disabled={!payload.trim()}>连接电脑<ArrowRight size={16} /></button>
      <button type="button" className="secondary" onClick={() => { setPayload(''); onPaste(false); act('scan') }}><Camera size={17} />改用扫码</button>
      <button type="button" className="text-action" onClick={() => { setPayload(''); onPaste(false) }}>返回连接方式</button>
    </form> : phase === 'idle' ? <>
      <div className="device-card"><LinkDiagram phase={phase} /><div className="instructions">
        <strong>在电脑上准备配对码</strong>
        <ol><li>在「设置 → 通用」中开启手机远程。</li><li>打开手机远程面板，选择工作区并生成二维码。</li></ol>
      </div></div>
      <button className="primary" onClick={() => act('scan')}><ScanLine size={18} />扫码配对</button>
      <button className="secondary" onClick={() => onPaste(true)}><Clipboard size={16} />粘贴配对信息</button>
      {state.remembered && <button className="text-action" onClick={() => act('reconnect')}>重新连接已配对电脑</button>}
    </> : step >= 0 ? <>
      <div className="device-card"><LinkDiagram phase={phase} /><ol className="steps">
        {['连接信令服务', '建立 UDP 直连', '等待桌面授权'].map((label, i) =>
          <li key={label} aria-current={i === step ? 'step' : undefined}>{i < step ? <Check size={15} /> : <Circle size={12} />}
            <span>{label}</span><small>{i < step ? '已完成' : i === step ? '进行中' : '待开始'}</small></li>)}
      </ol></div>
      <button className="secondary" onClick={() => act('disconnect')}>取消连接</button>
    </> : phase === 'online' ? <>
      <div className="device-card"><LinkDiagram phase={phase} /><dl className="facts">
        <dt>桌面设备</dt><dd>{state.desktop}</dd><dt>本机</dt><dd>{state.phone}</dd>
        <dt>连接路径</dt><dd>UDP 直连</dd><dt>本次授权工作区</dt><dd>{state.workspace}</dd>
      </dl></div>
      <button className="primary" onClick={() => act('sessions')}>进入工作区<ArrowRight size={16} /></button>
      <button className="secondary" onClick={() => act('disconnect')}><Unplug size={16} />断开连接</button>
    </> : <>
      <div className="device-card"><LinkDiagram phase={phase} /></div>
      {state.retryable && <button className="primary" onClick={() => act('reconnect')}><RefreshCw size={16} />重新连接</button>}
      <button className={state.retryable ? 'secondary' : 'primary'} onClick={() => act('pairing')}><QrCode size={18} />重新配对</button>
      {phase === 'camera' && <button className="secondary" onClick={() => onPaste(true)}><Clipboard size={16} />粘贴配对信息</button>}
    </>}
    {!paste && <div className="device-utilities">
      <button onClick={() => act('log')}>连接记录</button><button onClick={() => act('diagnostics')}>连接诊断</button>
    </div>}
  </section>
}
