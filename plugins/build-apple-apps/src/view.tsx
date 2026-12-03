import { useEffect, useState } from 'react'
import { call, mount, type PageProps } from '../../shared/workspace-page'
import type { BuildStatus } from './service'
import type { Environment } from './tools'
import './view.css'

function explanation(code: string, t: PageProps['t']) {
  const messages: Record<string, string> = {
    'requires-mac': t('此插件需要搭载 Apple 芯片的 Mac。', 'This plugin requires an Apple Silicon Mac.'),
    'requires-xcode': t('请安装完整版 Xcode，在 Xcode 设置中选择命令行工具，然后重新检测。', 'Install full Xcode and select it under Xcode Settings → Locations → Command Line Tools, then refresh.'),
    'no-iphone': t('请在 Xcode 设置的「组件」中安装 iOS 模拟器运行时，并在 Device Hub 或 Simulator 中创建一台 iPhone。', 'Install an iOS Simulator runtime in Xcode Settings → Components, then create an iPhone in Device Hub or Simulator.'),
    'simulator-unavailable': t('无法读取模拟器。请打开 Xcode 完成首次配置，再重新检测。', 'Unable to read simulator devices. Finish Xcode first-launch setup and refresh.'),
    'no-app-product': t('所选方案没有唯一可启动的 iOS App。请选择应用方案，或仅构建。', 'This scheme has no single runnable iOS app. Select an app scheme or use Build only.'),
    'build-busy': t('另一个构建或启动任务正在运行。', 'Another build or simulator launch is in progress.'),
    'invalid-device': t('设备已不可用，请重新检测。', 'This device is unavailable. Refresh the device list.'),
    'invalid-scheme': t('方案已更改，请重新检测。', 'The scheme changed. Refresh the project list.'),
    'invalid-project': t('工程已移出当前工作树或不再可用。', 'This project moved outside the worktree or is unavailable.'),
  }
  return messages[code] ?? code
}
function AppleApps({ api, t, active }: PageProps) {
  const [environment, setEnvironment] = useState<Environment>(), [project, setProject] = useState('')
  const [schemes, setSchemes] = useState<string[]>([]), [scheme, setScheme] = useState(''), [device, setDevice] = useState('')
  const [revision, refresh] = useState(0), [loading, setLoading] = useState(true), [pending, setPending] = useState(false)
  const [status, setStatus] = useState<BuildStatus>({ phase: 'idle', log: '', device: '' })
  const [error, setError] = useState(''), [frame, setFrame] = useState(''), [live, setLive] = useState(true)
  const running = ['building', 'booting', 'installing'].includes(status.phase)
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true); setError('')
    void call<Environment>(api, 'environment.read', {}, controller.signal).then(env => {
      setEnvironment(env); setProject(previous => env.projects.includes(previous) ? previous : env.projects[0] ?? '')
      setDevice(previous => env.devices.some(d => d.id === previous) ? previous : env.devices[0]?.id ?? '')
    }).catch(e => { if (!controller.signal.aborted) setError(e.message) }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [api, revision])
  useEffect(() => {
    const controller = new AbortController()
    setSchemes([]); setScheme('')
    if (project) void call<{ schemes: string[] }>(api, 'schemes.list', { project }, controller.signal).then(result => {
      setSchemes(result.schemes); setScheme(result.schemes[0] ?? '')
    }).catch(e => { if (!controller.signal.aborted) setError(e.message) })
    return () => controller.abort()
  }, [api, project, environment])
  useEffect(() => {
    if (!running) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      try {
        const next = await call<BuildStatus>(api, 'build.status', {}, controller.signal)
        setStatus(next)
        if (next.phase === 'running') setLive(true)
      } catch (e) { if (!controller.signal.aborted) setError(String(e)) }
      if (!controller.signal.aborted) timer = setTimeout(poll, 800)
    }
    timer = setTimeout(poll, 300)
    return () => { clearTimeout(timer); controller.abort() }
  }, [api, running])
  useEffect(() => {
    if (!active || !live || status.phase !== 'running' || status.device !== device) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function capture() {
      try {
        const result = await call<{ image: string }>(api, 'simulator.frame', { device }, controller.signal)
        if (!controller.signal.aborted) { setFrame(result.image); timer = setTimeout(capture, 1000) }
      } catch (e) { if (!controller.signal.aborted) { setLive(false); setError(String(e)) } }
    }
    void capture()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [api, active, device, status.phase, status.device, live])
  async function action(method: string, selected = device) {
    setPending(true); setError('')
    try {
      if (method === 'simulator.open') { await call(api, method, { device }); return }
      setFrame('')
      const next = await call<BuildStatus>(api, method, { project, scheme, device: selected })
      setStatus(next)
      if (next.phase === 'running') setLive(true)
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setPending(false) }
  }
  const phases: Record<BuildStatus['phase'], string> = {
    idle: '', building: t('正在构建…', 'Building…'), booting: t('正在启动模拟器…', 'Booting simulator…'),
    installing: t('正在安装并启动 App…', 'Installing and launching…'), running: t('模拟器已就绪', 'Simulator ready'),
    built: t('构建成功', 'Build succeeded'), failed: t('执行失败', 'Operation failed'), cancelled: t('已取消', 'Cancelled'),
  }
  const locked = loading || pending || running
  const preview = status.phase === 'running' && device === status.device
  return <main className="apple"><header><h1>Build Apple Apps</h1><button disabled={locked} onClick={() => refresh(r => r + 1)}>{t('重新检测', 'Refresh')}</button></header>
    {environment?.xcode && <p className="hint">{environment.xcode}</p>}
    {environment?.issue && <p role="status">{explanation(environment.issue, t)}</p>}
    {environment?.xcode && <div className="fields">
      {environment.projects.length ? <label>{t('工程', 'Project')}<select value={project} disabled={locked} onChange={e => { setScheme(''); setProject(e.target.value) }}>
        {environment.projects.map(p => <option key={p}>{p}</option>)}</select></label> : <p>{t('当前工作树未找到 Xcode 工程、工作区或 Package.swift。', 'No Xcode project, workspace or Package.swift found in this worktree.')}</p>}
      {project && <label>{t('构建方案', 'Scheme')}<select value={scheme} disabled={locked || !schemes.length} onChange={e => setScheme(e.target.value)}>
        {!schemes.length && <option value="">{t('暂无可用方案', 'No scheme available')}</option>}
        {schemes.map(s => <option key={s}>{s}</option>)}</select></label>}
      {environment.devices.length > 0 && <label>{t('iPhone 模拟器', 'iPhone simulator')}<select value={device} disabled={locked}
        onChange={e => { setDevice(e.target.value); setFrame(''); setError('') }}>
        {environment.devices.map(d => <option key={d.id} value={d.id}>{d.name} · iOS {d.runtime}</option>)}</select></label>}
    </div>}
    {environment?.xcode && <div className="actions">
      <button className="primary" disabled={locked || !scheme || !device} onClick={() => void action('build.start')}>{t('构建并运行', 'Build and run')}</button>
      <button disabled={locked || !scheme} onClick={() => void action('build.start', '')}>{t('仅构建', 'Build only')}</button>
      <button disabled={locked || !device} onClick={() => void action('simulator.start')}>{t('启动预览', 'Start preview')}</button>
      {running && <button disabled={pending} onClick={() => void action('build.cancel')}>{t('取消任务', 'Cancel operation')}</button>}
    </div>}
    <output role="status">{loading ? t('正在检测…', 'Checking environment…') : phases[status.phase]}</output>
    {error && <p role="alert">{explanation(error, t)}</p>}
    {preview && <section><div className="actions"><h2>{t('模拟器预览', 'Simulator preview')}</h2>
      <button disabled={pending} onClick={() => { setError(''); setLive(v => !v) }}>{live ? t('暂停画面', 'Pause preview') : t('恢复画面', 'Resume preview')}</button>
      <button disabled={pending} onClick={() => void action('simulator.open')}>{t('在模拟器中交互', 'Interact in Simulator')}</button></div>
      {frame && <img className="device-screen" src={frame} alt={t('所选 iPhone 的当前画面', 'Current screen of the selected iPhone')} />}</section>}
    {status.log && <details open={status.phase === 'failed'}><summary>{t('构建与运行日志', 'Build and run log')}</summary><pre>{status.log.split('\n').map(line => explanation(line, t)).join('\n')}</pre></details>}
  </main>
}
mount(AppleApps)
