import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { isAbsolute, join, relative, sep } from 'node:path'
import type { JsonValue } from '@janusx/plugin-sdk'
import type { NativePluginImplementation } from '@janusx/plugin-sdk/native'
import { availablePhones, projectArgs, projectsIn, runTool, simulatorApp, type Environment, type ToolRunner } from './tools'

export type BuildStatus = { phase: 'idle' | 'building' | 'booting' | 'installing' | 'running' | 'built' | 'failed' | 'cancelled'; log: string; device: string }
const idle = (): BuildStatus => ({ phase: 'idle', log: '', device: '' })
type Page = { root: string; closed: AbortController; environment?: Environment; status: BuildStatus; job?: { cancel: AbortController; done: Promise<void> } }

export async function createService(context: JsonValue, run: ToolRunner = runTool): Promise<NativePluginImplementation> {
  const { directory } = context as { directory: string }
  const pages = new Map<string, Page>()
  const supported = process.platform === 'darwin' && process.arch === 'arm64'
  const devices = async (cwd: string, signal: AbortSignal) => availablePhones(await run('/usr/bin/xcrun', ['simctl', 'list', 'devices', 'available', '--json'], { cwd, signal }))
  async function inventory(page: Page, signal: AbortSignal): Promise<Environment> {
    const env: Environment = { xcode: '', projects: [], devices: [], issue: '' }
    if (!supported) return { ...env, issue: 'requires-mac' }
    const options = { cwd: page.root, signal }
    try { env.xcode = (await run('/usr/bin/xcodebuild', ['-version'], options)).split('\n')[0] }
    catch { return { ...env, issue: 'requires-xcode' } }
    env.projects = await projectsIn(page.root)
    try { env.devices = await devices(page.root, signal) } catch { env.issue = 'simulator-unavailable' }
    if (!env.issue && !env.devices.length) env.issue = 'no-iphone'
    return env
  }
  async function selection(page: Page, local: string, signal: AbortSignal) {
    if (!page.environment?.projects.includes(local)) throw new Error('invalid-project')
    const selected = await projectArgs(page.root, local)
    const listing = JSON.parse(await run('/usr/bin/xcodebuild', [...selected.args, '-list', '-json'], { cwd: selected.cwd, signal }))
    const schemes: string[] = (listing.workspace?.schemes ?? listing.project?.schemes ?? []).filter((s: unknown) => typeof s === 'string' && s.length > 0)
    return { ...selected, schemes }
  }
  async function build(page: Page, input: Record<string, JsonValue>, signal: AbortSignal, previewOnly: boolean) {
    const status = page.status
    const log = (text: string) => { status.log = (status.log + text).slice(-18_000) }
    const options = { cwd: page.root, signal }
    const device = status.device
    if (device && !(await devices(page.root, signal)).some(d => d.id === device)) throw new Error('invalid-device')
    let appPath = '', bundle = ''
    if (!previewOnly) {
      const local = String(input.project), scheme = String(input.scheme)
      const project = await selection(page, local, signal)
      if (!project.schemes.includes(scheme)) throw new Error('invalid-scheme')
      const key = createHash('sha256').update(page.root + '\0' + local).digest('hex')
      const derived = join(directory, 'DerivedData', key)
      await mkdir(derived, { recursive: true })
      const args = [...project.args, '-scheme', scheme, '-sdk', 'iphonesimulator', '-destination',
        device ? 'platform=iOS Simulator,id=' + device : 'generic/platform=iOS Simulator', '-derivedDataPath', derived]
      await run('/usr/bin/xcodebuild', [...args, 'build'], { cwd: project.cwd, signal, log })
      if (!device) { status.phase = 'built'; return }
      const settings = JSON.parse(await run('/usr/bin/xcodebuild', [...args, '-showBuildSettings', '-json'], { cwd: project.cwd, signal })) as
        { target: string; buildSettings: Record<string, string> }[]
      const apps = settings.filter(({ buildSettings: s }) => s.PRODUCT_TYPE === 'com.apple.product-type.application' && s.PLATFORM_NAME === 'iphonesimulator')
      const product = (apps.find(a => a.target === scheme) ?? (apps.length === 1 ? apps[0] : null))?.buildSettings
      if (!product?.FULL_PRODUCT_NAME?.endsWith('.app') || !product.PRODUCT_BUNDLE_IDENTIFIER) throw new Error('no-app-product')
      appPath = await realpath(join(product.TARGET_BUILD_DIR, product.FULL_PRODUCT_NAME))
      const child = relative(await realpath(derived), appPath)
      if (!child || isAbsolute(child) || child === '..' || child.startsWith('..' + sep)) throw new Error('invalid-product')
      bundle = product.PRODUCT_BUNDLE_IDENTIFIER
    }
    status.phase = 'booting'
    await run('/usr/bin/xcrun', ['simctl', 'bootstatus', device, '-b'], { ...options, log })
    if (!previewOnly) {
      status.phase = 'installing'
      await run('/usr/bin/xcrun', ['simctl', 'install', device, appPath], { ...options, log })
      await run('/usr/bin/xcrun', ['simctl', 'launch', device, bundle], { ...options, log })
    }
    status.phase = 'running'
  }
  async function release(owner: string) {
    const page = pages.get(owner)
    if (!page) return
    pages.delete(owner)
    page.closed.abort()
    await page.job?.done
  }
  return {
    async call(method, value, requestSignal): Promise<JsonValue> {
      const { instanceId, project, input } = value as { instanceId: string; project: { root: string } | null; input: Record<string, JsonValue> }
      if (!instanceId || !project?.root) return { error: 'project-required' }
      let page = pages.get(instanceId)
      if (page && page.root !== project.root) return { error: 'invalid-project' }
      if (!page) { page = { root: project.root, closed: new AbortController(), status: idle() }; pages.set(instanceId, page) }
      const signal = AbortSignal.any([requestSignal, page.closed.signal, AbortSignal.timeout(24_000)])
      const options = { cwd: page.root, signal }
      try {
        if (method === 'environment.read') return page.environment = await inventory(page, signal)
        if (!supported || !page.environment?.xcode) throw new Error('requires-xcode')
        if (method === 'build.status') return { ...page.status }
        if (method === 'build.cancel') { page.job?.cancel.abort(); await page.job?.done; return { ...page.status } }
        if (method === 'schemes.list') return { schemes: (await selection(page, String(input.project), signal)).schemes }
        const device = typeof input.device === 'string' ? input.device : ''
        if (device && !page.environment.devices.some(d => d.id === device)) throw new Error('invalid-device')
        if (method === 'build.start' || method === 'simulator.start') {
          if (Array.from(pages.values()).some(p => p.job)) throw new Error('build-busy')
          const previewOnly = method === 'simulator.start'
          if (previewOnly && !device) throw new Error('invalid-device')
          const cancel = new AbortController()
          const jobSignal = AbortSignal.any([cancel.signal, page.closed.signal, AbortSignal.timeout(20 * 60_000)])
          page.status = { phase: previewOnly ? 'booting' : 'building', device, log: '' }
          const current = page
          const done = build(current, input, jobSignal, previewOnly).catch(cause => {
            current.status.phase = cancel.signal.aborted || current.closed.signal.aborted ? 'cancelled' : 'failed'
            current.status.log = (current.status.log + '\n' + String(cause instanceof Error ? cause.message : cause)).slice(-18_000)
          }).finally(() => { delete current.job })
          page.job = { done, cancel }
          return { ...page.status }
        }
        if (!device) throw new Error('invalid-device')
        if (method === 'simulator.open') {
          const developer = (await run('/usr/bin/xcode-select', ['-p'], options)).trim()
          await run('/usr/bin/open', ['-a', await simulatorApp(developer), '--args', '-CurrentDeviceUDID', device], options)
          return { opened: true }
        }
        if (method !== 'simulator.frame') throw new Error('unknown-method')
        if (page.status.phase !== 'running' || device !== page.status.device) throw new Error('preview-inactive')
        await mkdir(directory, { recursive: true })
        const temp = await mkdtemp(join(directory, 'frame-'))
        try {
          const image = join(temp, 'frame.jpg'), scaled = join(temp, 'preview.jpg')
          await run('/usr/bin/xcrun', ['simctl', 'io', device, 'screenshot', '--type=jpeg', image], options)
          await run('/usr/bin/sips', ['-Z', '900', '-s', 'formatOptions', '65', image, '--out', scaled], options)
          const bytes = await readFile(scaled)
          if (bytes.length > 2_500_000) throw new Error('frame-too-large')
          return { image: 'data:image/jpeg;base64,' + bytes.toString('base64') }
        } finally { await rm(temp, { recursive: true, force: true }) }
      } catch (cause) {
        return { error: cause instanceof Error ? cause.message.slice(-1500) : 'command-failed' }
      }
    },
    releaseContext: release,
    async stop() { await Promise.all(Array.from(pages.keys(), release)) },
  }
}
