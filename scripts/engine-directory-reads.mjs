// weave:desktop-release-build-inputs
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// Installed engine contracts and native directory readers are also used outside
// the desktop bundle. Verify both sides of each edit and keep upstream archives intact.
// weave:terminal-cli-antigravity
const edits = [
  // weave:agent-superagent-long-context — keep exact references in the journal,
  // bound the model-facing prefix and leave room for two 10k tool batches plus framing.
  {
    file: '@janus-agent/chat-core/dist/main/llm/managed-chat-session.js',
    upstream: '2569f84027c25ddd9d06b2165abb08e3e65a254dfbe84b903046c4af6985a738',
    patched: '7c6b6b345d7626ea49f6d615c924cb6a0a3d77fce8b9c623e520c49c878e43cc',
    transform: source => source
      .replace('const summaryMessage =', `const recentReferences = refs => {
    const visible = [];
    let left = 1024;
    for (let i = refs.length - 1; i >= 0 && left > 0; i--) {
        const size = estimateContextTokens(JSON.stringify(refs[i])) + 1;
        if (size > left) continue;
        visible.push(refs[i]);
        left -= size;
    }
    if (visible.length < refs.length)
        visible.push((refs.length - visible.length) + ' references omitted. Look up originals before relying on them.');
    return visible.reverse();
};
const toolReserve = budget => Math.min(2 * (10000 + 512) + 2048, Math.floor(budget * 0.50));
const summaryMessage =`)
      .replace("references.join(", "recentReferences(references).join(")
      // At the tool boundary keep enough room for another page and its framing.
      .replace('if (!options.force && total(before) <= this.budget(options))', `const page = options.reserveToolPages && options.toolTokens && before.some(m => m.role === 'tool')
            ? Math.min(2048, Math.floor(this.budget(options) * .2)) : 0;
        if (!options.force && total(before) <= this.budget(options) - page)`)
      .replace('!selected.length && options.keepRecentUnits !== undefined',
        '!selected.length && (options.keepRecentUnits !== undefined || (!options.force && page))')
      .replace('const target = this.budget(options, .6);', `const reserve = options.reserveToolPages && options.toolTokens ? toolReserve(this.budget(options)) : 0;
        const target = Math.min(this.budget(options, .6), this.budget(options) - reserve);`)
      .replace('remaining > target || room() < desired',
        'remaining > target || room() < desired + reserve')
      .replace('Math.min(ceiling, room())', 'Math.min(ceiling, Math.max(Math.min(1024, room()), room() - reserve))')
      .replace('const evidence = [];', `if (options.reserveToolPages && options.toolTokens) available = Math.max(0, available - toolReserve(this.budget(options)));
        const evidence = [];`),
  },
  // weave:agent-superagent-long-context — page before serializing resource receipts.
  {
    file: '@janus-agent/janus-agent/dist/superagent/chat-tools.js',
    upstream: '0390242683ec59f04a09aa4d955e44d5ce668c76e62992b2f5becd0dc9180b72',
    patched: '0c3b2495984e764d96cf4ca5672d2eaecb90711d70b14f87ffe1d6241eb6ff3c',
    transform: source => source
      .replace('outputBudget.reset(readBudget);', `if (options.getToolRoom)
            readBudget = Math.min(readBudget, options.getToolRoom());
        outputBudget.reset(readBudget);`)
      .replace('const resourceId = inputProjections.get(context[current].content);', `if (options.getToolRoom)
                    available = Math.max(0, available - Math.min(8192, Math.floor(contextTokenBudget(settings.model, settings.toolTokens) * .35)));
                const resourceId = inputProjections.get(context[current].content);`),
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
