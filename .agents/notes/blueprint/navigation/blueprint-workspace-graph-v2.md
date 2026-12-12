---
{
  "schema": "harness-note/2",
  "id": "8ebc6a9a-0c61-5134-aba9-8562dd734ddb",
  "kind": "decision",
  "lifecycle": "archived",
  "created": "2026-09-23",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/e7c03317-8bb8-4d1d-a1b2-832be6c5a3c5",
  "class": "architecture",
  "extensions": {
    "r5Migration": {"sourceHash":"59858642b4e12bf56f2e48417a044445924e40534ae0c2c779c0630bba290d63"},
    "r6Organization": {
      "sourcePath": ".agents/notes/2026-09-23-agent-note-blueprint-workspace-visualization-v2--8ebc6a9a.md",
      "sourceHash": "e0cee52d8ea4386513af598e32c4ba54f089b34d49e3a999c064f78b560e3fee",
      "originalBodyHash": "61e417ad5b19a890e83bc3ac48ea018de0e1558122cfbbf0674510293d0a8ac0",
      "category": "formal",
      "reason": "Retains the source decision in proposed lifecycle; body documents Blueprint workspace visualization (V2). No age-based archival.",
      "edits": [
        "Rebased Markdown destination: ./2026-09-22-blueprint-note-graph-readonly.md -> ./2026-09-22-blueprint-note-graph-readonly--1432f7b8.md",
        "Removed redundant Agent Note title prefix",
        "Removed lifecycle duplicated by frontmatter"
      ],
      "baseline": {
        "revision": "d59d9a8808cf2e3a2f02520144d8371a20ebdf56",
        "path": ".agents/notes/proposed/architecture/2026-09-23-blueprint-workspace-graph-v2.md",
        "sourceHash": "4ea846f9fd2c0222c212e0b6878f7d470bc21673839c2342ba4ba1a77b616ae8",
        "originalBodyHash": "7e080b72f6eaa2227245b04bb0d49a2d36ff8b5fbd296e64bc921420dea40a5f"
      }
    }
  },
  "updated": "2026-12-12T05:34:14.308Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/17bbe20e-f05c-470c-aee1-3f92a86369ab",
  "disposition": {"reason":"旧桌面执行、蓝图原型和第一版接入方案已由工作树内的官方插件与 harness-note/2 接替。保留历史设计理由和既有验收条款。"}
}
---
# 早期三栏蓝图原型

Extends [the read-only NoteGraph proposal](./blueprint-note-graph-readonly.md) with the locked
view-layer design. Interactive prototype: `design/blueprint-note-graph.html` (v9). V3 (composition blueprint
spanning workspaces) is recorded separately and builds on this note without changing it.

## Problem

原始 Note 的只读投影还需要定义模块浏览、正文与讨论如何共享空间。

## Decision

原型将单工作区的画布、阅读与对话并排组织。现行插件按宽度复用详情区域，见[模块浏览](requirements/module-browsing.md)。

## Non-goals (explicitly V3)

跨工作区自动组合曾是后续设想，当前画布只显示所选根目录。

## Alternatives considered

固定三栏便于同时查看，但在窄窗口中会挤压正文和画布。

## Acceptance criteria

- [ ] Toolbar exposes zero create/delete entries; the only edit entry focuses the chat turn.
- [ ] Both filter dropdowns use the custom Select language with straight-bar selection; no native select remains.
- [ ] Terminal icons match `assets/icons/*` 1:1; hover pre-warm, launching guard, and bound reuse behave per spec.
- [ ] Node state reads from one status dot + text tags; legend covers every dot and edge style on canvas.
- [ ] Loading skeleton + stagger entry + rev bump replay on demand; layout persists locally only.
- [ ] Composer carries no model/permission chips; approval uses exactly one native card.

## Consequences

保留原交互的验收条件供追溯，当前导航和布局由[导航模块](module.md)负责。
