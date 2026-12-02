import QRCode from 'qrcode'
import { DEFAULT_EXPERIMENTAL_FEATURES } from '../../../src/shared/ipc/experimental'
import type { MobileHostOptions, MobileHostStatus } from '../../../src/shared/ipc/remote'
import { useWorkspaceStore } from '../../../src/renderer/src/stores/workspace'

const workspace = { id: 'intro-project', name: 'Intro project', path: 'C:/intro-project' }
const idle = (): MobileHostStatus => ({
  running: false, state: '已关闭', terminals: [], devices: [], workspaces: [workspace],
  lanAddresses: [{ name: 'Wi-Fi', address: '192.0.2.1' }],
})
const fixture = { failSave: false, starts: 0, disables: 0, status: idle() }
const snapshot = () => structuredClone(fixture.status)
const features = () => ({ ...DEFAULT_EXPERIMENTAL_FEATURES, remoteControl: localStorage.getItem('fixture:remote') === 'true' })
Object.assign(window.electron.experimental, {
  get: async () => features(),
  update: async (value: { remoteControl?: boolean }) => {
    if (fixture.failSave) throw new Error('Fixture save failure')
    localStorage.setItem('fixture:remote', String(value.remoteControl))
    if (!value.remoteControl) { fixture.disables++; fixture.status = idle() }
    return features()
  },
})
Object.assign(window.electron.remote, {
  status: async () => snapshot(),
  start: async (options: MobileHostOptions) => {
    fixture.starts++
    const qr = await QRCode.toDataURL('JanusX mobile remote UI test. '.repeat(8), { scale: 8, margin: 4, errorCorrectionLevel: 'M' })
    Object.assign(fixture.status, {
      running: true, workspaceId: options.workspaceId, localSignal: !options.signalUrl,
      signalUrl: options.signalUrl || 'ws://192.0.2.1/signal', state: '等待手机扫码', expiresAt: Date.now() + 300000, qr,
    })
    return snapshot()
  },
  approve: async (id: string) => {
    const pending = fixture.status.pending
    if (!pending || id !== pending.id) throw new Error('Unknown request')
    fixture.status.devices.push(pending)
    delete fixture.status.pending
    fixture.status.connectedDeviceId = id
    fixture.status.terminals = [{ id: 'remote-session', pid: 123, alive: true }]
    useWorkspaceStore.getState().addTerminalForWorkspace({
      id: 'remote-session', workspaceId: workspace.id, name: 'Claude Code', cwd: workspace.path, preset: 'claude',
      shell: 'powershell.exe', pid: 123, status: 'running',
    })
    return snapshot()
  },
  reject: async () => { delete fixture.status.pending; return snapshot() },
  revoke: async (id: string) => {
    fixture.status.devices = fixture.status.devices.filter(device => device.id !== id)
    if (fixture.status.connectedDeviceId === id) delete fixture.status.connectedDeviceId
    return snapshot()
  },
  stop: async () => { fixture.status = idle(); return snapshot() },
})
Object.assign(window, { remoteFixture: fixture })
