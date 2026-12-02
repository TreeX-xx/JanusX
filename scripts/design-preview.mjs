// On-demand client for a local JanusX managed agent session.
import process from 'node:process'
import { request } from 'node:http'

const [target, ...rest] = process.argv.slice(2)
const usage = 'Usage: node scripts/design-preview.mjs <worktree-relative .jsx/.tsx/.vue/.html/.htm file or local page URL> | --home'
if (!target || rest.length || target === '--help') {
  console.log(usage)
  process.exit(target === '--help' ? 0 : 2)
}
const { JANUSX_HOOK_PORT: port, JANUSX_HOOK_TERMINAL_ID: terminal, JANUSX_HOOK_DESIGN_TOKEN: token } = process.env
if (!terminal || !token || !/^\d{1,5}$/.test(port ?? '') || Number(port) > 65535 || Number(port) < 1) {
  console.error('This session has no JanusX design connection. Start a managed agent session in the updated desktop app.')
  process.exit(1)
}
try {
  const status = await new Promise((accept, reject) => {
    const call = request({
      host: '127.0.0.1', port: Number(port), path: '/api/design/open', method: 'POST',
      agent: false, signal: AbortSignal.timeout(5000),
      headers: { authorization: 'Bearer ' + token, 'x-janusx-terminal': terminal, 'content-type': 'application/json' },
    }, response => {
      response.resume()
      accept(response.statusCode)
    })
    call.on('error', reject)
    call.end(JSON.stringify({ source: target === '--home' ? null : target }))
  })
  if (status !== 202) throw new Error('Request rejected (' + status + '). Check the session and the design file path or local page address.')
  console.log('Design request accepted for this session.')
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
