// Note: .agents/notes/plugins/design/requirements/design-plugin-live-preview.md
// On-demand client for a local JanusX managed agent session.
import process from 'node:process'
import { request } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'

const help = `Usage: node "$JANUSX_DESIGN_CLIENT" <command>
  <target>                 Preview a worktree-relative JSX, TSX, Vue, HTML or HTM file,
                           a local project URL, or a source returned by list.
  --home                   Show Design home.
  list [query]             Find saved designs by name or source (JSON).
  open-name <name>         Preview one exact, unique library name.
  sources [query]          Find candidate project files by path (JSON).
  services                 List running project pages (JSON).
  capabilities | doctor    Check desktop, plugin, commands and session access.
  create <file.tsx> <name>  Create a new component and library entry.
  archive <source>          Remove only the library record. Preserve project files.
  relink <source> <file>    Reconnect an entry to an existing worktree file.
  independent list | independent create <name>    Worktree-local independent designs.
  pages <source>            Show the main entry and linked pages.
  page add|rename <source> <target> <name>    Link a worktree file, local page or registered independent design.
  page remove <source> <target>    Unlink the page, keeping its files.
  page open <source> <name>        Preview a named page.
  history <source>          List up to 50 revisions (most recent first).
  checkpoint <source> [name]    Save the current source and its local dependencies.
  visual <source> <new-folder> <id> [second-id] [size]    Render revisions without restoring. Compare two as PNGs.
  diff <source> <from> <to>     Compare revision IDs.
  restore <source> <id> <current-id>    Restore an owned design after checkpointing.
  fork <source> <new-folder> [id]      Branch and register a design.
  bundle <source> <new-folder> [id]    Deliver source, assets and a dependency manifest.
  assets <source> [file]    List referenced assets or copy a worktree asset into assets/.
  snapshot                 Return current elements with short-lived refs (max 300).
  click | hover <ref>       Interact with a visible, enabled element in interaction mode.
  fill <ref> <value> | press <ref> <key> | scroll <dy> [ref]
  wait <text> | reload | reset    Wait up to 10s, or reload the document (reset also fits).
  locate | styles | ancestors | measure [ref] [other-ref]   Default to selected element.
  tokens | variants        Inspect CSS variables and component exports.
  apply <JSON>             Set viewport, theme, locale, props or variant.
  boards <source>          List saved boards.
  board add <source> <name> <JSON> | board remove <source> <name>
  board switch <name>      Apply the current design's saved board.
  audit [all|layout|spacing|contrast|interaction|resources|console|responsive]
  batch <source> <new-folder> [sizes...] [--full]    Render saved boards (or sizes),
                           PNGs, side-by-side HTML and JSON checks in the background.
  current                  Read this session's source, live target and mode.
  status [--wait]          Read readiness, render error and viewport. Wait up to 30s while loading.
  selection                Read the user-selected element, bounds and styles in Design mode.
  viewport <size>          phone, tablet, desktop, auto, or WIDTHxHEIGHT (240–3840, up to 8 MP).
  screenshot [file.png]    Capture the visible preview at its CSS dimensions.
  compare <base.png> [diff.png] Compare against the live preview. Optionally mark changed pixels.
  export <file.png|file.pdf|file.html>    Export PNG, one-page raster PDF or offline HTML image.
                           Files are worktree-relative. Use existing folders and new filenames.
  save <target> <name>     Save to the current worktree library and print the entry (JSON).
                           Use 1–160 characters. The same source updates the existing entry.
                           Saving leaves the current preview unchanged.`

const { JANUSX_HOOK_PORT: port, JANUSX_HOOK_TERMINAL_ID: terminal, JANUSX_HOOK_DESIGN_TOKEN: token } = process.env
async function call(action, body = {}) {
  if (!terminal || !token || !/^\d{1,5}$/.test(port ?? '') || Number(port) > 65535 || Number(port) < 1) {
    throw new Error('This session has no JanusX design connection. Start a managed agent session in the updated desktop app.')
  }
  const response = await new Promise((accept, reject) => {
    const req = request({
      host: '127.0.0.1', port: Number(port), path: '/api/design/' + action, method: 'POST',
      agent: false, signal: AbortSignal.timeout(action === 'visual' ? 130000 : action === 'batch' ? 65000 : ['sources', 'fork', 'bundle', 'checkpoint', 'restore'].includes(action) ? 15000 : 5000),
      headers: { authorization: 'Bearer ' + token, 'x-janusx-terminal': terminal, 'content-type': 'application/json' },
    }, accept)
    req.on('error', reject)
    req.end(JSON.stringify(body))
  })
  let text = ''
  response.setEncoding('utf8')
  for await (const chunk of response) text += chunk
  const status = response.statusCode
  const result = JSON.parse(text)
  if (status !== (action === 'open' ? 202 : 200)) {
    const reason = status === 404 ? 'This desktop version does not support that design command.'
      : status === 403 ? 'Check the managed session and Design plugin access.'
      : result.error ?? 'Check the worktree, design target and command arguments.'
    throw new Error('Request rejected (' + status + '). ' + reason)
  }
  if (!result.ok) throw new Error('Design request failed.')
  return result.data
}

async function open(source) {
  await call('open', { source })
  console.log('Design request accepted for this session.')
}

function size(value) {
  const preset = new Map([['phone', '390x844'], ['tablet', '768x1024'], ['desktop', '1440x900']])
  const match = /^(\d{3,4})[xX×](\d{3,4})$/.exec(preset.get(value) ?? value)
  if (!match) throw new Error('Use phone, tablet, desktop or WIDTHxHEIGHT.')
  return { width: Number(match[1]), height: Number(match[2]) }
}
function settings(text) {
  const value = JSON.parse(text)
  if (typeof value.viewport === 'string') value.viewport = size(value.viewport)
  return value
}
async function run([command, ...args]) {
  const [a, b, c, d] = args
  const n = args.length
  const send = async (action, body) => console.log(JSON.stringify(await call(action, body)))
  if (command === 'doctor' && !n) {
    try { return await send('capabilities') } catch (error) {
      process.exitCode = 1
      return console.log(JSON.stringify({ connected: false, error: error.message }))
    }
  }
  if (['capabilities', 'snapshot', 'tokens', 'variants', 'reload'].includes(command) && !n) return send(command)
  if (command === 'reset' && !n) { await call('viewport', { viewport: null }); return send('reload') }
  if (['click', 'hover'].includes(command) && n === 1) return send(command, { ref: a })
  if (command === 'fill' && n === 2) return send(command, { ref: a, value: b })
  if (command === 'press' && n === 2) return send(command, { ref: a, key: b === 'Space' ? ' ' : b })
  if (command === 'scroll' && (n === 1 || n === 2)) return send(command, { dy: Number(a), ref: b })
  if (command === 'wait' && n === 1) {
    const deadline = Date.now() + 10000
    const start = await call('current')
    do {
      const result = await call('wait', { text: a })
      if (result.source !== start.source) throw new Error('The preview changed.')
      if (result.found) return console.log(JSON.stringify(result))
      await delay(250)
    } while (Date.now() < deadline)
    throw new Error('Visible text not found within 10s.')
  }
  if (['locate', 'ancestors', 'styles', 'measure'].includes(command) && n <= (command === 'measure' ? 2 : 1)) return send(command, { ref: a, other: b })
  if (command === 'audit' && n <= 1) return send(command, { check: a ?? 'all' })
  if (command === 'apply' && n === 1) return send(command, { settings: settings(a) })
  if (command === 'board') {
    if (a === 'add' && n === 4) return send('boards', { source: b, name: c, settings: settings(d) })
    if (a === 'remove' && n === 3) return send('boards', { source: b, name: c, remove: true })
    if (a === 'switch' && n === 2) {
      const { source } = await call('current')
      const board = (await call('boards', { source })).boards.find(item => item.name === b)
      if (!board) throw new Error('Unknown board for this design.')
      return send('apply', { settings: board.settings, source })
    }
  }
  if (command === 'pages' && n === 1) return send('pages', { source: a })
  if (command === 'page') {
    if ((a === 'add' || a === 'rename') && n === 4) return send('pages', { source: b, change: { operation: a, target: c, name: d } })
    if (a === 'remove' && n === 3) return send('pages', { source: b, change: { operation: a, target: c } })
    if (a === 'open' && n === 3) {
      const page = (await call('pages', { source: b })).pages.find(item => item.name === c)
      if (!page) throw new Error('Unknown page. Use pages <source> to list names.')
      return open(page.source)
    }
  }
  if (command === 'create' && n === 2) return send(command, { output: a, name: b })
  if (command === 'relink' && n === 2) return send(command, { source: a, replacement: b })
  if (command === 'independent' && ((a === 'list' && n === 1) || (a === 'create' && n === 2))) return send(command, { operation: a, name: b })
  if (['archive', 'history', 'assets', 'boards'].includes(command) && n === 1) return send(command, { source: a })
  if (command === 'assets' && n === 2) return send('import', { source: a, asset: b })
  if (command === 'checkpoint' && (n === 1 || n === 2)) return send(command, { source: a, name: b })
  if (command === 'visual' && n >= 3 && n <= 5) {
    const last = args.at(-1)
    const viewport = n > 3 && !last.includes('-') ? size(last) : undefined
    return send('visual', { source: a, output: b, revisions: args.slice(2, viewport ? -1 : undefined), viewport })
  }
  if (command === 'diff' && n === 3) return send(command, { source: a, from: b, to: c })
  if (command === 'restore' && n === 3) return send(command, { source: a, revision: b, expected: c })
  if (['fork', 'bundle'].includes(command) && (n === 2 || n === 3)) return send(command, { source: a, output: b, revision: c })
  if (command === 'batch' && n >= 2) {
    const sizes = args.slice(2).filter(value => value !== '--full').map(size)
    return send(command, { source: a, output: b, sizes: sizes.length ? sizes : undefined, full: args.slice(2).includes('--full') })
  }
  if (command === '--help' && !args.length) return console.log(help)
  if (command === '--home' && !args.length) return open(null)
  if (command === 'status' && (!args.length || (args.length === 1 && args[0] === '--wait'))) {
    const deadline = Date.now() + 30000
    let status = await call('status')
    while (args.length && status.state === 'loading' && Date.now() < deadline) {
      await delay(300)
      status = await call('status')
    }
    if (args.length && status.state !== 'ready') process.exitCode = 1
    return console.log(JSON.stringify(status))
  }
  if (['current', 'services', 'selection'].includes(command) && !args.length) return console.log(JSON.stringify(await call(command)))
  if (command === 'viewport' && args.length === 1) {
    return send(command, { viewport: a === 'auto' ? null : size(a) })
  }
  if (command === 'screenshot' && args.length <= 1) {
    const output = args[0] ?? 'design-' + Date.now() + '.png'
    return console.log(JSON.stringify(await call(command, { output })))
  }
  if (command === 'export' && args.length === 1) return console.log(JSON.stringify(await call(command, { output: args[0] })))
  if (command === 'compare' && (args.length === 1 || args.length === 2)) {
    return console.log(JSON.stringify(await call(command, { baseline: args[0], output: args[1] })))
  }
  if (command === 'open-name' && args.length === 1) {
    const matches = (await call('list')).filter(item => item.name === args[0].trim())
    if (!matches.length) throw new Error('No exact match. Use list [query] to find saved designs.')
    if (matches.length > 1) throw new Error('Multiple designs have this name. Use list [query] and open the intended source.')
    return open(matches[0].source)
  }
  if ((command === 'list' || command === 'sources') && args.length <= 1) {
    const items = await call(command)
    const query = args[0]?.toLowerCase()
    const matches = item => typeof item === 'string' ? item.toLowerCase().includes(query)
      : item.name.toLowerCase().includes(query) || item.source.toLowerCase().includes(query)
    return console.log(JSON.stringify(query ? items.filter(matches) : items))
  }
  if (command === 'save' && args.length === 2) {
    const [source, title] = args
    const name = title.trim()
    if (source && name && name.length <= 160) return console.log(JSON.stringify(await call('save', { source, name })))
  }
  if (command && !args.length && !['save', 'open-name', 'viewport', 'export', 'compare'].includes(command) && !command.startsWith('--')) return open(command)
  console.error(help)
  process.exitCode = 2
}

try {
  await run(process.argv.slice(2))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
