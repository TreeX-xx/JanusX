import { useState } from 'react'
import { Button, Input, SettingsCheckbox } from '@janusx/ui'
import { ChevronDown, ChevronRight, Eye, EyeOff, Fingerprint, LoaderCircle, ShieldCheck } from 'lucide-react'
import { tr } from './i18n'
import type { PanelProps } from './components'

export function Connection({ state, run }: PanelProps) {
  const [advanced, setAdvanced] = useState(!!state.target && state.target.port !== 22)
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const verify = state.phase === 'verify'
  const [port, setPort] = useState(String(state.target?.port ?? 22))
  async function submit(form: HTMLFormElement) {
    if (busy || state.busy || !form.reportValidity()) return
    setBusy(true)
    const data = new FormData(form)
    const args = { host: data.get('host'), username: data.get('username'), password: data.get('password'),
      label: data.get('label') ?? '', port: Number(port), bind: data.has('bind') }
    const password = form.elements.namedItem('password') as HTMLInputElement
    password.value = ''
    setShow(false)
    try { await run('connect', args) } finally { args.password = null; setBusy(false) }
  }
  if (verify || state.phase === 'connecting') return <section className="connect">
    {verify ? <Fingerprint size={30} /> : <LoaderCircle className="spin" size={25} />}
    <h1>{verify ? tr('核对 SSH 主机指纹', 'Verify SSH host key') : tr('正在连接', 'Connecting')}</h1>
    <p className="mono">{state.target?.host} · {state.target?.port}</p>
    {verify && <>
      <code className="fingerprint">{state.fingerprint}</code>
      <p>{tr('请通过服务器控制台或管理员核对 SHA256 指纹。确认后会在本机记住此主机密钥，再提交登录凭据。', 'Compare this SHA256 fingerprint with the server console or administrator. After confirmation, the host key is saved locally before login.')}</p>
    </>}
    <div className="actionRow">
      <Button onClick={() => void run('disconnect')}>{tr('取消', 'Cancel')}</Button>
      {verify && <Button variant="primary" onClick={() => void run('verify', state.fingerprint)}>
        <ShieldCheck size={15} />{tr('指纹一致，继续', 'Trust matching key')}</Button>}
    </div>
  </section>
  // JanusX intentionally disables HTML form submission in plugin views. Only invoke the native RPC.
  return <form className="connect" onSubmit={e => e.preventDefault()} autoComplete="off" onKeyDown={e => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.target instanceof HTMLInputElement && e.target.type !== 'checkbox') {
      e.preventDefault()
      void submit(e.currentTarget)
    }
  }}>
    <h1>{tr('添加服务器', 'Add server')}</h1>
    <p>{tr('通过 SSH 连接远程工作环境', 'Connect to a remote Windows environment over SSH')}</p>
    <label>{tr('主机地址', 'Host')}<Input name="host" required maxLength={253} spellCheck={false} defaultValue={state.target?.host} placeholder={tr('IP 地址或主机名', 'IP address or hostname')} /></label>
    <label>{tr('用户名', 'Username')}<Input name="username" required maxLength={128} spellCheck={false} defaultValue={state.target?.username} placeholder={tr('Windows 用户名', 'Windows username')} /></label>
    <label>{tr('密码', 'Password')}
      <span className="password"><Input name="password" type={show ? 'text' : 'password'} autoComplete="off" spellCheck={false}
        maxLength={1024} required placeholder={tr('仅用于本次连接', 'Used only for this connection')} />
        <Button variant="plain" size="icon" aria-label={show ? tr('隐藏密码', 'Hide password') : tr('显示密码', 'Show password')}
          onClick={() => setShow(!show)}>{show ? <EyeOff /> : <Eye />}</Button>
      </span>
    </label>
    <Button variant="plain" className="advanced spread" aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}>
      <span className="row">{advanced ? <ChevronDown /> : <ChevronRight />}{tr('高级设置', 'Advanced')}</span><span>SSH · {port}</span>
    </Button>
    <div className="fields" hidden={!advanced}>
      <label>{tr('端口', 'Port')}<Input name="port" type="number" min={1} max={65535} required value={port} onChange={e => setPort(e.target.value)} /></label>
      <label>{tr('备注名', 'Alias')}<Input name="label" maxLength={80} defaultValue={state.target?.label} placeholder={tr('可选', 'Optional')} /></label>
    </div>
    {state.managed ? <>
      <label className="row opt"><SettingsCheckbox name="bind" defaultChecked />{tr('绑定当前 Codex 会话', 'Bind to current Codex session')}</label>
      <p className="hint">{tr('绑定后，模型可查询概览、容器、脱敏日志和你选择的配置。每次变更均需单独批准。', 'Binding shares system metrics, containers, filtered logs and selected files with the model. Each change needs your approval.')}</p>
    </> : <p className="hint">{tr('当前仅限面板操作。启用插件后，请新开或续接本项目的 Codex 会话，再连接以授权模型调用。', 'Panel only. Start or resume a managed Codex session in this project before connecting to enable model access.')}</p>}
    <Button variant="primary" className="connectButton" disabled={busy}
      onClick={e => void submit(e.currentTarget.form!)}>{tr('测试连接', 'Test connection')}</Button>
  </form>
}
