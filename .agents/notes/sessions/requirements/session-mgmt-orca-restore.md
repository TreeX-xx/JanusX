---
{
  "schema": "harness-note/2",
  "id": "3e9ec8d6-9ccc-44ee-ba3f-c1b577d88b7b",
  "kind": "requirement",
  "lifecycle": "archived",
  "created": "2026-09-22",
  "class": "feature",
  "relations": [
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/b3704d91-c17d-4492-ae71-a44cfec8bbd7"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/e782007f-d07b-4f60-be32-63d1b22ec1f8"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/18fffeff-4922-423d-9f15-0e27f69048d2"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/36a4c7d5-fc0f-4436-9fc0-f925ef8fc4f7"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/c23ebb35-2d89-4c56-8dee-03bb7e277a22"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/7cc69d43-fa82-4b5e-9ac1-fe32fa4f0d5f"}
  ],
  "extensions": {
    "r5Migration": {
      "sourceHash": "c7bc9d083a19ff84d5d9e9d9709013b4b6b1e4a2cd2d437953d4f499fbe9866a",
      "repairs": [
        "relations[0].reason",
        "relations[1].reason",
        "relations[2].reason",
        "relations[3].reason",
        "relations[4].reason"
      ],
      "originalRelations": [
        {
          "type": "related-to",
          "target": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/b3704d91-c17d-4492-ae71-a44cfec8bbd7",
          "reason": "V1 session ledger owns identity and scoped checkpoints this requirement re-presents"
        },
        {
          "type": "related-to",
          "target": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/e782007f-d07b-4f60-be32-63d1b22ec1f8",
          "reason": "Unified inline timeline plus modal diff is the layout this requirement retires from the right dock"
        },
        {
          "type": "related-to",
          "target": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/18fffeff-4922-423d-9f15-0e27f69048d2",
          "reason": "Pull-mode transcript backfill is the scanner this requirement extends into detail reading"
        },
        {
          "type": "related-to",
          "target": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/36a4c7d5-fc0f-4436-9fc0-f925ef8fc4f7",
          "reason": "Turn-owned prompt plus excerpt fields seed the preview layer this requirement keeps"
        },
        {
          "type": "related-to",
          "target": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/c23ebb35-2d89-4c56-8dee-03bb7e277a22",
          "reason": "Workspace session plus checkpoint requirement is the parent scope this requirement narrows to presentation and restore"
        }
      ]
    },
    "r6Organization": {
      "sourcePath": ".agents/notes/2026-09-22-agent-note-orca-aligned-session-management-with-restore-points-and-windo--3e9ec8d6.md",
      "sourceHash": "1b420af1667bc3dc8db091d8aafc07b77e3c9e0f25c1faee2a0b6d66ffff7e20",
      "originalBodyHash": "69806e70a43113f48db3ef49e3d00a3bc50a91b2cecc9e49c7956d1e7a5789c3",
      "category": "formal",
      "reason": "Retains the source requirement in draft lifecycle; body documents Orca-aligned session management with restore points and windowed reading. No age-based archival.",
      "edits": ["Removed redundant Agent Note title prefix"],
      "baseline": {
        "revision": "d59d9a8808cf2e3a2f02520144d8371a20ebdf56",
        "path": ".agents/notes/proposed/feature/2026-09-22-session-mgmt-orca-restore.md",
        "sourceHash": "1b420af1667bc3dc8db091d8aafc07b77e3c9e0f25c1faee2a0b6d66ffff7e20",
        "originalBodyHash": "69806e70a43113f48db3ef49e3d00a3bc50a91b2cecc9e49c7956d1e7a5789c3"
      }
    }
  },
  "updated": "2026-12-12T05:36:05.481Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/dc1aca7c-408f-406d-add4-ba78d556b662",
  "disposition": {"reason":"已取消的检查点与早期综合清单不再作为现行需求。仍有效的行为由各职责模块维护，原 AC 保留供追溯。"}
}
---

# 历史需求 · 会话分层阅读与旧还原点

## Expected behavior

原需求将会话列表、回合预览和完整正文分层，并计划在同一视图中展示还原点。当前阅读行为见[会话详情](../records/module.md)。[文件检查点](../checkpoints/module.md)已经退役，下面的验收编号仅供追溯。

## Proposal

当前列表和历史详情按需读取转录，正文、原生身份和窗口范围分别核对。旧还原点条款不再适用。

## Alternatives considered

在列表中加载每轮完整正文会放大首屏开销，按需加载需要维持阅读位置。

## Acceptance criteria

- [ ] AC-1: L1 cards show engine icon with type name, truncated first prompt as title, short preview line, status badge, mono line carrying turn count, checkpoint count, and recency, external marker where applicable, and expand affordance.
- [ ] AC-2: L2 preview shows capped first prompt with expand-to-full affordance and Copy, session metadata (working directory, branch, model, message count), and the two most recent turns with kind badges, without duplicating L1 status or count meta lines.
- [ ] AC-3: L3 window opens from 查看详情, centers under the traffic bar, and scrolls full turns with prompts, excerpts, badges, and transcript reference.
- [ ] AC-4: L3 prose resolves from a bounded transcript read with head-plus-tail fallback, corrupt-line tolerance, and excerpt-first instant render.
- [ ] AC-5: Internal mutating turns bind one checkpoint each; pure question turns render a dashed no-change strip preserving alignment.
- [ ] AC-6: External sessions show no checkpoint chrome in any layer and expose transcript actions only.
- [ ] AC-7: Internal L3 turns expose inline diff with file list plus code pane, binary and oversized rows labelled unexpanded, and session-scoped two-step restore with prune warning and conflict disclosure.
- [x] AC-8: Claude/Codex/Opencode same-engine Continue and Resume restore native history for internal/external rows without prompt injection. Missing ID disables Resume; unavailable history or engine changes on explicit Resume reject. Continue without ID retains an explained handoff, and Copy command remains available with a native identity.
- [x] AC-9: The card fold control renders borderless: no hairline frame on the chevron button, with hover/focus affordance and the 240ms rotation motion preserved.
- [ ] AC-10: The L2 first-prompt block caps its display (line or character budget with surrogate-safe truncation) and offers an explicit expand-to-full affordance; unbounded first prompts never push the card open.

AC-8 保留编号并按用户确认的三引擎范围修订；原“内部均交接”验收属于此前行为。执行侧由 `tests/e2e/desktop-session-continue.spec.ts` 的真实 IPC/PTY、模拟 CLI 演练覆盖（该演练对应 `workspace-session-checkpoint-continue.md` 的 AC-4 演练，不覆盖本需求 AC-4 的 L3 转录读取）；缺少 ID、Copy 参数及归档入口判断由 session-continue-resume 单测覆盖，历史与配置来源由 session-recovery 单测覆盖。具体运行结果归恢复 Note，不代表真实账户模型调用已验证。AC-9 仍由 planche-theme 的无边框钉选覆盖。AC-1 与 AC-2 按 [Session card L1 carries the v6 summary rows](../records/session-card-surface.md) 架构决策明确层级边界：L1 拥有引擎、状态、计数与新鲜度；L2 承载目录分支、受截断首 prompt 与最近轮次，与 AC-10 截断预算（四行 clamp、160 字符预算及展开入口已实现，Copy 始终复制全文）保持一致；本需求 AC-4（L3 prose 解析与容错）仍待独立验证，本文件 AC-4 保持未勾选，其余验收状态本轮不变。

## Risks

窗口切换要防止旧会话的异步结果覆盖新会话，详见[阅读调度](../records/session-open-stall.md)。
