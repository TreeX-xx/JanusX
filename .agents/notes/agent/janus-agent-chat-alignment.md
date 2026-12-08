---
{
  "schema": "harness-note/2",
  "id": "6813a52b-249b-556e-a0eb-55acc6930922",
  "kind": "decision",
  "lifecycle": "implemented",
  "created": "2026-09-12",
  "class": "feature",
  "extensions": {
    "r6Organization": {
      "sourcePath": ".agents/notes/2026-09-12-agent-note-janus-chat-aligns-to-janus-agent-event-contract--6813a52b.md",
      "sourceHash": "f995a5df626f90bb3b494be6b8038c6e737d6a3b1a480bb90917b78d10a05576",
      "originalBodyHash": "b1ed87894191ac1ceeb2fc6018e0995f7782f5c2ac3153da1a5e8d26aaafa1be",
      "category": "formal",
      "reason": "Retains the source decision in implemented lifecycle; body documents Janus chat aligns to janus-agent event contract. No age-based archival.",
      "edits": ["Removed redundant Agent Note title prefix","Removed lifecycle duplicated by frontmatter"],
      "baseline": {
        "revision": "d59d9a8808cf2e3a2f02520144d8371a20ebdf56",
        "path": ".agents/notes/implemented/feature/2026-09-12-janus-agent-chat-alignment.md",
        "sourceHash": "f995a5df626f90bb3b494be6b8038c6e737d6a3b1a480bb90917b78d10a05576",
        "originalBodyHash": "b1ed87894191ac1ceeb2fc6018e0995f7782f5c2ac3153da1a5e8d26aaafa1be"
      }
    }
  },
  "updated": "2026-12-08T07:06:32.752Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/95ec5f71-33e3-4f71-aa05-d3e725c33b10"
}
---
# Janus chat aligns to janus-agent event contract


## Harness 场景、工具与响应时间

桌面应用固定的引擎起点是 `1dbc7002`。独立 janus-agentX 的对照起点是 `4df4c44`，实现提交为 `eee712dc`。本次按两个宿主各自的入口接入。独立引擎的正式 Note 记录了发现过程、Codex 和 Pi 的固定源码链接、九项决定、逐项测试，以及可复跑的基准。其标识为 `note://62b44166-82f0-41ff-838d-e2b02388ed06/f44b4764-36d8-4472-bc3b-97d6fa39b5e9`。[独立引擎评审与测量](../../../../janus-agentX/.agents/notes/agent/harness-reliability.md)

| 桌面改动 | 复查与测试 |
|---|---|
| Janus Chat 普通解释、翻译和写作使用纯对话工具集。仓库只读场景提供搜索、分段读取及 Git 查证。系统提示按本轮实际工具生成。表达含混时保留通用工作工具和宿主审批。 | `chat-turn-guard` 在真实引擎流边界检查解释 TCP 的请求带零个工具，同时检查无 MCP 握手、无工程提醒。用明确的读仓和备忘录请求复核工具可见性。 |
| 桌面按需配置共享 MCP 管理器。显式指定服务的白名单可只预热对应服务。取消等待可让其他使用者继续，退出时关闭在途连接。 | `configured-agent-mcp` 覆盖失败后重试、并发调用者独立取消和关闭。独立引擎另用真实 stdio 子进程测同轮发现、执行、取消和进程掉线重连。 |
| 相邻读取可并发，修改、命令与外部调用保持顺序。模型接收受预算约束的结果，UI 和审计可读取完整详情。 | `engine-packages` 从桌面实际安装包执行同批先写后读，确认读取到新值。65,536 字节单行回放得到 40,000 字节，通用 MCP 输出进入模型时为 39,997 字节。 |
| 备忘录、Note、提醒、明确的连接器请求和工作流使用相应宿主工具。SuperAgent 的协调、后台执行、工具调用前的干预、手动压缩和对话权限均保留原宿主语义。 | `janus-agent-ports`、`janus-chat-recall`、`chat-tool-events`、`superagent-context`、`chat-model-stream` 和 `automation-chat-tools` 覆盖宿主边界与事件。桌面继续从宿主配置读取协议，沿用既有会话事件持久化。CLI 的追加会话文件和显式启用的 Responses 增量传输在独立入口验证。 |

交付构建为 `a63496c7d7acc14b`。五个变更包固定到应用及 Blueprint 的依赖锁，第六个包继续使用其原有内容。将补丁应用至旧包解包后的目录，与六个发布包的全部 dist 文件逐一比对，并检查包 SHA-256、两个 npm 锁中的 SHA-512 以及实际安装内容。仓库内清单记录来源提交和补丁哈希。[交付清单](../../../vendor/janus-agent/manifest.json) · [可重放补丁](../../../vendor/janus-agent/harness-reliability.patch)

独立 CLI 的离线 HTTP 回放在新旧版各执行 80 次，160 次均达成固定断言。普通解释首包从 25,473 字节降至 814 字节，工具定义从 4,365 token 降至 0。配置 24 个 MCP 工具时，创建会话至首个可见事件 P50 从 443.63 ms 降至 0.60 ms。读取真实 README 保持两轮，首包工具定义从 4,365 降至 1,519 token。计费、真实网络首字和开放式任务正确率需要线上数据，桌面的 Electron 渲染时间也未包含在这组数值内。[基准脚本](../../../../janus-agentX/scripts/bench-harness.mjs)

桌面引擎与集成定向测试 95 项通过，1 项真实模型用例按环境跳过。类型检查、应用构建和固定包校验通过。桌面全量单元套件在新包上为 4,821 项通过、53 项失败、48 项跳过，在保留相同工作区改动的旧包隔离副本为 4,819 项通过、53 项失败、48 项跳过。两次有 52 项失败用例及另两个加载失败的测试文件完全同名，涉及更新器、外部 CLI 探测、打包边界、Blueprint、UI 等。剩余一项在新包上是 AgentTurnSentinel 的文件监听超时，在旧包上是团队令牌轮换。新包将监听、Note 快照和团队服务分组重跑，32 项全部通过。

## Problem

The chat contract in `src/shared/ipc/llm.ts` drifts from chat-core in both directions. The local union lacks `todo_update`, `question_requested`, and `question_resolved`, so `chat-orchestrator.ts` fails typecheck when the loop forwards upstream events and the renderer can neither show agent todos nor answer mid-turn questions. The local union also carries `tool_display`, which upstream deleted, and JanusX feeds it by forwarding raw stream events into IPC — the exact path upstream documents as in-process only. Without a `QuestionPort`, every `ask_user` call takes the non-interactive deny branch and the user never sees the question. Meanwhile the chat UI embeds workspace panes and workspace attach controls, while workspace agent work belongs to janus-agentX.

## Decision

The local `ChatAgentEvent` tracks chat-core's union one-to-one: todo and question variants plus their payload types live in `src/shared/ipc/llm.ts`, and `tool_display` is gone with its producer `chat-stream-display.ts`. The orchestrator passes no `onStreamEvent` adapter to `runChatTurn`, so tool display follows the upstream raw `tool_call_*` and `tool_execution_*` events the reducer already handles. A shell-owned `llm:chat:answer-question` channel carries renderer answers; `chat-orchestrator.ts` holds pending resolvers keyed by call id, settles them on answer, abort, and request-finally, and exposes the bridge through a pure `question` passthrough in `janus-agent-ports.ts`. The renderer keeps the latest todo snapshot and open questions in `JanusRuntimeState`, renders a todo strip and an option/custom question gate above the composer, and answers through `services/llm.ts`. The `janus-chat` pane type, its factory, the store open/remove actions, the `JanusChatPane` wrapper, the `workspace` prop, the resource scope UI, and the embed entry points in Titlebar and Island are removed; `retainWorkspacePaneContent` drops legacy chat tabs from persisted snapshots, and roundtable resources plus approval cards keep working untouched.

## Alternatives considered

- Add only the missing variants and keep `tool_display` — strongest case is the smallest diff with no display regression. The driver that rules it out is the upstream contract: raw stream events must not cross IPC, and keeping a parallel display event preserves the dual-source drift that caused this note.
- Remove the chat backend too and route everything through janus-agent — strongest case is one agent implementation with no shell duplication. The driver that rules it out is scope: recall, capture, steering, and approval plumbing stay shell-owned, and the request asks for display alignment plus UI removal only.
- Vendor janus-agentX instead of `file:` linking — strongest case is hermetic builds and an end to dist-freshness doubt. The driver that rules it out is release impact: packaging, dist sync, and the sibling-repo workflow need their own decision.
- Do nothing / reuse — staying put keeps the shipped chat untouched. The cost is a red typecheck, invisible mid-turn questions that always auto-deny, and two competing workspace-embedding surfaces.

## Consequences

- **Gains**: `ChatAgentEvent` compiles against the loop output again; mid-turn questions block on a real gate with per-question single/multi pick, custom answers, and cancel; abort and request end always settle pending questions as cancelled. Persisted `janus-chat` tabs migrate out silently on snapshot retain.
- **Costs and limits**: Redacted arg/result digests from `tool_display` no longer render; tool cards show upstream names, keys, and status only. Previously attached workspaces still apply but gain no UI to change; the orphaned `resource`/`closeChat` i18n keys stay until a catalog pass. Full-repo verification stays partial in this environment: `node_modules` misses packages (`@ai-sdk/*`, `@electron-toolkit/utils`, `@babel/core`, `.bin`), so typecheck reports only those plus untouched strict-unused findings, eslint cannot load, and 24 unrelated test files fail on missing modules or in-flight drift; the island e2e specs were updated consistently but not executed here.
