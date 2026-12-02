// Note: .agents/notes/desktop/reproducible-verification.md
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// Installed engine contracts and native directory readers are also used outside
// the desktop bundle. Verify both sides of each edit and keep upstream archives intact.
// Note: .agents/notes/terminal/ideas/agy-cli-integration.md
const edits = [
  {
    // git check-ignore may exit before reading stdin for a non-Git workspace.
    file: '@janus-agent/agent-core/dist/main/agent/environment/janus-workspace-fs.js',
    upstream: 'c03449f804f263c2908720d9598df7486946ea9d904d57c573a8c923303ad396',
    patched: '40c90d174dca073190e821f5cec92abeb91b78abe89e70c0b78eda9fcba49cf7',
    transform: source => source.replace("        command.stdin.end(`",
      "        command.stdin.on('error', (error) => { if (error.code !== 'EPIPE') resolveIgnored(new Set(paths)); });\n        command.stdin.end(`"),
  },
  {
    file: '@janus-agent/agent-core/dist/shared/ipc/checkpoint.d.ts',
    upstream: '1862f15a79fb403414af4fc8c4dd2e53eb6c22817416e2683c6dec0f45f5a975',
    patched: 'd298d146e1fd81e6230d7372c2e31c0944f8902124638c47ad8229dc7eff7d8c',
    transform: source => source.replace("'dsh';", "'dsh' | 'agy';"),
  },
  {
    file: '@janus-agent/janus-agent/dist/superagent/contracts/conversation-display.d.ts',
    upstream: 'd61497ade4f37b49613ba832f3b1877562695835c6edc4021d339e1a9193eb92',
    patched: 'b1f4d67c70c16a700dfd0a86fefc3c57d10bae86a901f55ee4a582c9be557d44',
    transform: source => source.replace("'dsh';", "'dsh' | 'agy';"),
  },
  {
    file: '@janus-agent/janus-agent/dist/superagent/contracts/conversation-display.js',
    upstream: 'e7c53ac2a88679ba04aa0904e847643bdeef631df8528e387c2b04b4cd469d8e',
    patched: '858f54bd58f7fb428d80ebf0c5225631d378bab013a916690ef4babfb33f0e5a',
    transform: source => source.replace("'dsh'].includes(engine)", "'dsh', 'agy'].includes(engine)"),
  },
  {
    file: '@janus-agent/node-hosts/dist/workflowx-detection.js',
    upstream: '47577b35db68d06b4431eb28db6db936450d3c2aa3a26149f4035b76a16bf07b',
    patched: '00a632597307b3104b888b005a75bb808b8cc75e54ae34d8098446f9add87318',
    transform: source => source.replace('import { open, opendir }', 'import { open, opendir, readdir }')
      .replace('const dir = await opendir(path);', "const dir = process.platform === 'win32' ? await readdir(path, { withFileTypes: true }) : await opendir(path);"),
  },
  {
    file: '@janus-agent/agent-core/dist/main/agent/checkpoint/checkpoint-manager.js',
    upstream: 'aafffbbea2b828a1f8411687d50942c74dc35ed044375a5c2b9b6c7d5f3e0481',
    patched: 'fbdc0b49e579a609230eb5c64164b79cd0fc3be5b255d58ef1c5eca7c0183d82',
    transform: source => source.replace('const entries = await opendir(root);',
      "const entries = process.platform === 'win32' ? await readdir(root, { withFileTypes: true }) : await opendir(root);"),
  },
]
const digest = bytes => createHash('sha256').update(bytes).digest('hex')

export function installedEngineDigest(file, upstream) {
  return edits.find(edit => edit.file === file && edit.upstream === upstream)?.patched ?? upstream
}

export function prepareEngineDirectoryReads(root) {
  for (const edit of edits) {
    const path = join(root, 'node_modules', edit.file)
    const source = readFileSync(path)
    const current = digest(source)
    if (current === edit.patched) continue
    if (current !== edit.upstream) throw new Error('Unexpected engine source for directory handling: ' + edit.file)
    const patched = edit.transform(source.toString('utf8'))
    if (digest(patched) !== edit.patched) throw new Error('Directory handling patch mismatch: ' + edit.file)
    const temporary = path + '.' + randomUUID()
    try {
      writeFileSync(temporary, patched, { flag: 'wx' })
      renameSync(temporary, path)
    } finally {
      rmSync(temporary, { force: true })
    }
  }
}
