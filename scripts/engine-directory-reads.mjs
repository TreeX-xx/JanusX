// weave:desktop-release-build-inputs
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// Installed engine contracts and native directory readers are also used outside
// the desktop bundle. Verify both sides of each edit and keep upstream archives intact.
// weave:terminal-cli-antigravity
const edits = [
  // weave:workbench-skills-mcp — keep the connection shared, apply project restrictions
  // before lazy connection, discovery and invocation. Preserve the exact owner on tools.
  {
    file: '@janus-agent/node-hosts/dist/mcp.js',
    upstream: 'ad45d47628cf6167a408b5a40716301456f3752735eb2fa757027ef3c28183dd',
    patched: '45e4a049c67ad838a0e675116800f8956c5603f580bbad534e6575e3ca5330d0',
    transform: source => source
      .replace('async prepareAllowlist(names, signal)', 'async prepareAllowlist(names, signal, projects = [])')
      .replace('&& tools.some(name =>', '&& projects.every(id => this.allowServer?.(id, row.server) !== false) && tools.some(name =>')
      .replace('async discover(query, server, signal)', 'async discover(query, server, signal, project)')
      .replace('&& (!server ||', '&& this.allowServer?.(project, row.server) !== false && (!server ||')
      .replace('const definition = { name, description:', 'const definition = { name, mcpServer: server, description:')
      .replace('if (input.workspaceId !== context.workspaceId)', `if (this.allowServer?.(context.workspaceId, server) === false)
                        throw new Error('MCP server excluded by project policy');
                    if (input.workspaceId !== context.workspaceId)`)
      .replace('const result = await client.callTool', `if (this.allowServer?.(context.workspaceId, server) === false)
                        throw new Error('MCP server excluded by project policy');
                    const result = await client.callTool`)
      .replace('execute: () => ({ servers: this.status.map', 'execute: (_input, context) => ({ servers: this.status.filter(row => this.allowServer?.(context.workspaceId, row.server) !== false).map')
      .replace('input.server : undefined, context.signal)', 'input.server : undefined, context.signal, context.workspaceId)'),
  },
  {
    file: '@janus-agent/node-hosts/dist/mcp.d.ts',
    upstream: '8491563af4ab16c7f5c730f01b1a5c61348311713833353d15b6c52ba72b8302',
    patched: '607925f001019d8f7b868a1f4bd5beeff86008bc286fb728846232776f1a1b06',
    transform: source => source.replace('    prepareAllowlist(names: string[], signal?: AbortSignal)', `    allowServer?: (workspaceId: string, server: string) => boolean;
    prepareAllowlist(names: string[], signal?: AbortSignal, projects?: string[])`),
  },
  // Desktop Codex uses the engine's request ownership, validation and resolution
  // for tool approvals too. Keep managed Worker policy separate. weave:workbench-conversation-native-chat
  {
    file: '@janus-agent/janus-agent/dist/superagent/native/codex-conversation.js',
    upstream: 'ea60a1f3641f9078a4db5852bf267715afb36b62cfa9178e16df4524aab3b27a',
    patched: 'dbda02a78ea294d7d237979f5b5fab77caa83e7bf639f6491ba7490569b9b55a',
    transform: source => source
      .replace('this.approvalDecisions.clear();', 'this.approvalDecisions.clear();\n            this.permissionRequests.clear();')
      .replace('= codexApprovalChoices(p, file);', '= (!this.managed && !legacy && this.desktopCommandChoices ? this.desktopCommandChoices : codexApprovalChoices)(p, file);')
      .replace('        if (message.id !== undefined && method && !this.nativeRequests.has(message.id))', `        const desktopTool = !this.managed && method === 'mcpServer/elicitation/request' && message.id !== undefined;
        if (desktopTool && this.nativeRequests.has(message.id)) return;
        if (message.id !== undefined && method && !this.nativeRequests.has(message.id))`)
      .replace('        const activeTurn = p.threadId', `        if (desktopTool) {
            const tool = this.desktopToolApproval?.(message.id, p);
            if (tool) {
                // Like item/permissions, MCP returns a complete result without a decision wrapper.
                this.permissionRequests.add(message.id);
                this.approvalDecisions.set(message.id, tool.decisions);
                this.state.approvals.push(tool.approval);
                this.changed();
                return;
            }
        }
        const activeTurn = p.threadId`),
  },
  {
    file: '@janus-agent/janus-agent/dist/superagent/native/codex-conversation.d.ts',
    upstream: '3fbe0ff9c1352f6e81613a35680fa3ddc801eac14f56b620208c4affb19c853c',
    patched: '90d345a75fa36b8cf083384ec760a65bf5cbd9773df6d647a6141a9296ae6d30',
    transform: source => source.replace('    protected receive(', `    protected desktopToolApproval?: (id: string | number, params: CodexRpc) => { approval: ConversationSnapshot['approvals'][number]; decisions: Map<string, unknown> } | undefined;
    protected desktopCommandChoices?: typeof import('./codex-questions.js').codexApprovalChoices;
    protected receive(`),
  },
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
