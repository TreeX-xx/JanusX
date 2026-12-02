import { createRequire } from 'node:module'
import { fork } from 'node:child_process'
import { copyFile, mkdtemp, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import runner from './runner.mjs?asset'
import inspector from './inspector.mjs?asset'
import previewStyles from './preview-styles.mjs?asset'
import { designRuntimeDirectory } from './standalone-modules'

// Checked against the worktree inputs again by each new runner.
const recentStyles = new Map<string, string>()

export function requirePreviewDependencies(root: string, source = 'entry.tsx') {
  const resolveProject = createRequire(join(root, 'package.json')).resolve
  const vue = /\.vue$/i.test(source)
  for (const pkg of vue ? ['vite', 'vue', '@vitejs/plugin-vue'] : ['vite', 'react', 'react-dom/client']) {
    try { resolveProject(pkg) } catch { throw new Error(vue ? 'DESIGN_VUE_DEPENDENCIES' : 'DESIGN_DEPENDENCIES') }
  }
}

export async function designSource(root: string, source: string): Promise<string> {
  if (typeof source !== 'string' || isAbsolute(source) || !/\.(jsx|tsx|vue|html?)$/i.test(source)) throw new Error('Choose a React, Vue or HTML file.')
  const path = await realpath(resolve(root, source)).catch(error => {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') throw new Error('DESIGN_SOURCE_MISSING')
    throw error
  })
  const rel = relative(root, path)
  if (rel.startsWith('..' + sep) || isAbsolute(rel) || !/\.(jsx|tsx|vue|html?)$/i.test(rel) || !(await stat(path)).isFile()) throw new Error('Select a design file in this worktree.')
  return rel.split(sep).join('/')
}

export async function startDesignPreview(root: string, source: string, tempRoot: string, signal: AbortSignal, onExit: () => void): Promise<string> {
  requirePreviewDependencies(root, source)
  signal.throwIfAborted()
  const cache = await mkdtemp(join(tempRoot, 'janusx-design-'))
  const script = join(cache, 'preview.mjs')
  let child: ReturnType<typeof fork>
  try {
    const files = [
      copyFile(runner, script),
      copyFile(inspector, join(cache, 'inspector.mjs')),
      copyFile(previewStyles, join(cache, 'preview-styles.mjs')),
    ]
    // The child runs outside Electron's archive. Both stylesheets are optional.
    const runtime = designRuntimeDirectory()
    if (runtime) files.push(copyFile(join(runtime, 'preview-styles.json'), join(cache, 'bundled-styles.json')).catch(() => {}))
    const previous = recentStyles.get(root)
    if (previous) files.push(writeFile(join(cache, 'worktree-styles.json'), previous).catch(() => {}))
    await Promise.all(files)
    signal.throwIfAborted()
    child = fork(script, [source], {
      cwd: root, silent: true, execArgv: [],
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', JANUSX_DESIGN_CACHE: join(cache, 'vite') },
    })
  } catch (error) {
    await rm(cache, { recursive: true, force: true })
    throw error
  }
  let forceStop: NodeJS.Timeout | undefined
  const stop = () => {
    if (child.connected) child.disconnect()
    child.kill()
    forceStop ??= setTimeout(() => child.kill('SIGKILL'), 1500)
    forceStop.unref()
  }
  signal.addEventListener('abort', stop, { once: true })
  if (signal.aborted) stop()
  child.on('message', (message: { styles?: string }) => {
    if (signal.aborted || typeof message?.styles !== 'string' || message.styles.length > 256 * 1024) return
    recentStyles.delete(root)
    recentStyles.set(root, message.styles)
    if (recentStyles.size > 4) recentStyles.delete(recentStyles.keys().next().value!)
  })
  child.stdout?.resume()
  let diagnostic = ''
  child.stderr?.on('data', data => { diagnostic = (diagnostic + String(data)).slice(-1600) })
  child.once('close', () => {
    if (!signal.aborted) onExit()
    clearTimeout(forceStop)
    signal.removeEventListener('abort', stop)
    void rm(cache, { recursive: true, force: true }).catch(() => {})
  })
  return new Promise((accept, reject) => {
    const timeout = setTimeout(() => { stop(); reject(new Error('Preview server startup timed out.')) }, 60000)
    const onReady = (message: { port?: number }) => {
      if (!Number.isInteger(message?.port) || !message.port || message.port < 1 || message.port > 65535) return
      child.off('message', onReady)
      clearTimeout(timeout)
      accept('http://127.0.0.1:' + message.port + '/__design/')
    }
    child.on('message', onReady)
    child.once('error', error => { clearTimeout(timeout); reject(error) })
    child.once('close', () => {
      clearTimeout(timeout)
      reject(new Error(diagnostic.trim() || 'Preview server stopped. Check the dependencies in this worktree.'))
    })
  })
}
