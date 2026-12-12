// Note: .agents/notes/plugins/design/requirements/design-plugin-live-preview.md
// On-demand client for a local JanusX managed agent session.
import process from 'node:process'
import { request } from 'node:http'

const help = `Usage: node "$JANUSX_DESIGN_CLIENT" <command>
  <target>                 Preview a worktree-relative JSX, TSX, Vue, HTML or HTM file,
                           a local project URL, or a source returned by list.
  --home                   Show Design home.
  list [query]             Find saved designs by name or source (JSON).
  open-name <name>         Preview one exact, unique library name.
  sources [query]          Find candidate project files by path (JSON).
  services                 List running project pages (JSON).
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
      agent: false, signal: AbortSignal.timeout(action === 'sources' ? 15000 : 5000),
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

async function run([command, ...args]) {
  if (command === '--help' && !args.length) return console.log(help)
  if (command === '--home' && !args.length) return open(null)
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
  if (command === 'services' && !args.length) return console.log(JSON.stringify(await call('services')))
  if (command === 'save' && args.length === 2) {
    const [source, title] = args
    const name = title.trim()
    if (source && name && name.length <= 160) return console.log(JSON.stringify(await call('save', { source, name })))
  }
  if (command && !args.length && !['save', 'open-name'].includes(command) && !command.startsWith('--')) return open(command)
  console.error(help)
  process.exitCode = 2
}

try {
  await run(process.argv.slice(2))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
