// Note: .agents/notes/plugins/design/requirements/design-plugin-live-preview.md
import { app, BrowserWindow, type NativeImage } from 'electron'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { isHtmlDesign } from '../../shared/design/targets'
import { DesignCommandError, type LibraryCommand, type BoardSettings } from './commands'
import { projectFile, comparePixels } from './artifacts'
import { ensureFolder, inside, type Files } from './files'
import { closePreview, connectPreview, reservePreview } from './services'
import { standaloneModule } from './standalone-modules'
import { openDesignHtml } from './html'
import { operate } from './operations'
import { history } from './history'

type Board = { name: string; settings: BoardSettings }
const fallback = { width: 390, height: 844 }
let busy = false

// Keep one hidden, sandboxed renderer for the duration of a batch. Never navigate the user's canvas.
export async function renderBoards(root: string, workspaceId: string, design: Files,
  command: Extract<LibraryCommand, { action: 'batch' }>, saved: Board[], active: () => boolean) {
  const boards: Board[] = command.sizes?.map(viewport => ({ name: viewport.width + '×' + viewport.height, settings: { viewport } }))
    ?? (saved.length ? saved : [{ name: 'Default', settings: { viewport: fallback } }])
  const { path, file } = await projectFile(root, command.output)
  if (!inside(root, path)) throw new DesignCommandError('Choose a new report folder.')
  const results: Array<{ name: string; width: number; height: number; png: string; audit: Record<string, unknown> }> = []
  await captureBoards(root, workspaceId, design, boards, !!command.full, active, async (image, index, width, height, audit) => {
    if (!index) await mkdir(path)
    const png = String(index + 1) + '.png'
    await writeFile(join(path, png), image.toPNG(), { flag: 'wx' })
    results.push({ name: boards[index].name, width, height, png, audit })
  })
  const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const html = '<!doctype html><meta charset="utf-8"><title>Design</title><style>body{display:flex;gap:24px;margin:24px;background:#eee;font:16px system-ui}figure{margin:0}img{margin-top:12px;display:block;box-shadow:0 2px 12px #0002}</style>' +
    results.map(row => '<figure><figcaption>' + escape(row.name) + ' · ' + row.width + ' × ' + row.height + '</figcaption><img src="' + row.png + '"></figure>').join('')
  await writeFile(join(path, 'index.html'), html, { flag: 'wx' })
  await writeFile(join(path, 'report.json'), JSON.stringify(results, null, 2), { flag: 'wx' })
  return { file: file + '/index.html', report: file + '/report.json', boards: results.map(({ audit, ...row }) =>
    ({ ...row, issues: Array.isArray(audit.issues) ? audit.issues.length : 0 })) }
}

async function captureBoards(root: string, workspaceId: string, design: Files, boards: Board[], expand: boolean,
  active: () => boolean, capture: (image: NativeImage, index: number, width: number, height: number, audit: Record<string, unknown>) => Promise<void>,
  snapshot?: string) {
  if (busy) throw new DesignCommandError('Wait for the current design batch to finish.')
  busy = true
  const lease = randomUUID()
  let window: BrowserWindow | undefined, release: (() => void) | undefined
  const timeout = setTimeout(() => { window?.destroy(); closePreview(lease) }, 60000)
  try {
    window = new BrowserWindow({ show: false, useContentSize: true, frame: false, webPreferences: {
      sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false,
      partition: 'janusx-design-' + lease,
    } })
    const contents = window.webContents
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    contents.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
    contents.session.setPermissionCheckHandler(() => false)
    contents.session.on('will-download', event => event.preventDefault())
    contents.on('will-navigate', event => event.preventDefault())
    contents.on('will-redirect', event => event.preventDefault())
    const local = design.independent || isHtmlDesign(design.source)
    let url
    if (local) {
      const resource = await openDesignHtml(contents.id, design.directory, design.independent ? 'index.html' : design.entry, () => { }, design.independent ? standaloneModule : undefined)
      release = resource.dispose
      url = resource.url
    } else {
      reservePreview(lease)
      url = await connectPreview(lease, workspaceId, root, design.source, app.getPath('temp'), () => window?.destroy(), snapshot)
    }
    const check = () => {
      if (!active() || contents.isDestroyed() || contents.getURL() !== url) throw new DesignCommandError('Batch preview stopped or changed.')
    }
    for (const [index, board] of boards.entries()) {
      if (!active()) throw new DesignCommandError('Design session closed.')
      const { width, height } = board.settings.viewport ?? fallback
      window.setContentSize(width, height)
      await contents.loadURL(url)
      check()
      const frame = contents.mainFrame
      if (!local && !(await frame.executeJavaScript(`(async () => {
        for (let attempt = 0; attempt < 400; attempt++) {
          if (document.documentElement.dataset.janusRendered) return true
          if (document.querySelector('vite-error-overlay')) return false
          await new Promise(resolve => setTimeout(resolve, 25))
        }
        return false
      })()`))) throw new DesignCommandError('Component failed to render in the background.')
      await operate(frame, { action: 'apply', settings: board.settings }, root).catch(() => {
        throw new DesignCommandError('Cannot apply board ' + (index + 1) + '. Check its component props and variant.')
      })
      const settle = async () => {
        const data = await frame.executeJavaScript('(' + settlePage.toString() + ')()')
        check()
        if (typeof data !== 'number') throw new DesignCommandError('Design render failed. Check the preview diagnostics.')
        return data
      }
      const full = await settle()
      let h = height
      if (expand && full > height) {
        if (full * width > 8_000_000 || full > 8000) throw new DesignCommandError('Full page exceeds the 8 MP or 8000 pixel height limit.')
        h = full
        window.setContentSize(width, h)
        await settle()
      }
      const audit = snapshot ? {} : await operate(frame, { action: 'audit', check: 'all' }, root).catch(() => {
        throw new DesignCommandError('Cannot inspect board ' + (index + 1) + '. Check the component preview.')
      })
      const image = await contents.capturePage({ x: 0, y: 0, width, height: h }, { stayHidden: true, stayAwake: true })
      check()
      if (image.isEmpty()) throw new DesignCommandError('No pixels returned for this board.')
      await capture(image.resize({ width, height: h, quality: 'best' }), index, width, h, audit)
    }
    check()
  } finally {
    clearTimeout(timeout)
    busy = false
    release?.()
    closePreview(lease)
    window?.destroy()
  }
}

// Only pixels return from a historical preview. Keep files out of the checkout
// and never replace or navigate the live canvas.
export async function renderRevisions(root: string, workspaceId: string, design: Files,
  ids: string[], settings: BoardSettings, active: () => boolean) {
  const images: Buffer[] = []
  let baseline: Buffer | undefined, changedRatio: number | undefined
  for (const id of ids) {
    if (!active()) throw new DesignCommandError('Design session closed.')
    const data = await history(root, design, { action: 'bundle', source: design.source, revision: id, output: '' }, active)
    if (!('files' in data) || !(data.files instanceof Map) || !data.files.has(design.entry)) throw new DesignCommandError('Revision unavailable.')
    const folder = await mkdtemp(join(await realpath(app.getPath('temp')), 'janusx-revision-'))
    try {
      for (const [name, file] of data.files) {
        const path = join(folder, name)
        if (!inside(folder, path)) throw new DesignCommandError('Invalid revision file.')
        if (dirname(path) !== folder) await ensureFolder(folder, dirname(path))
        await writeFile(path, file.bytes, { flag: 'wx', mode: 0o600 })
      }
      await captureBoards(root, workspaceId, { ...design, directory: folder }, [{ name: id, settings }], false, active,
        async (image, _, width, height) => {
          images.push(image.toPNG())
          if (ids.length === 2) {
            const bitmap = image.toBitmap()
            if (baseline) changedRatio = comparePixels(baseline, bitmap, width, height, false).changedRatio
            else baseline = bitmap
          }
        }, folder)
    } finally { await rm(folder, { recursive: true, force: true }) }
  }
  return { images, changedRatio }
}

async function settlePage() {
  await document.fonts.ready
  await Promise.all([...document.images].map(image => image.decode().catch(() => { })))
  await new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())))
  if (document.querySelector('vite-error-overlay,[data-design-render-error]')) return null
  return Math.max(document.documentElement.scrollHeight, document.body.scrollHeight, document.getElementById('root')?.scrollHeight ?? 0)
}
