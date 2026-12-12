---
{
  "schema": "harness-note/2",
  "id": "1432f7b8-6dff-5351-9e27-b1c3553bac0d",
  "kind": "decision",
  "lifecycle": "archived",
  "created": "2026-09-22",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/e7c03317-8bb8-4d1d-a1b2-832be6c5a3c5",
  "class": "architecture",
  "extensions": {
    "r6Organization": {
      "sourcePath": ".agents/notes/2026-09-22-agent-note-blueprint-becomes-a-read-only-notegraph-view-maintained-by-ag--1432f7b8.md",
      "sourceHash": "b45b68f235298f6fdba6b4f6ba082b356859660fa342be50465f131b7e2c8029",
      "originalBodyHash": "9cc0065b452daa40782f3e5ceda731783c53dd1a1382ccc5a594815a45540ddd",
      "category": "formal",
      "reason": "Retains the source decision in proposed lifecycle; body documents Blueprint becomes a read-only NoteGraph view maintained by agents. No age-based archival.",
      "edits": ["Removed redundant Agent Note title prefix","Removed lifecycle duplicated by frontmatter"],
      "baseline": {
        "revision": "d59d9a8808cf2e3a2f02520144d8371a20ebdf56",
        "path": ".agents/notes/proposed/architecture/2026-09-22-blueprint-note-graph-readonly.md",
        "sourceHash": "cf12cb8d3a076e434f2e70bc4edb43e395c26f8e30b4bd0de2b8f58263a10757",
        "originalBodyHash": "f64fcb53d49775eae7e9ac219bb328686620545e5b80c51704c51cad160410bb"
      }
    }
  },
  "updated": "2026-12-12T05:34:14.308Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/17bbe20e-f05c-470c-aee1-3f92a86369ab",
  "disposition": {"reason":"旧桌面执行、蓝图原型和第一版接入方案已由工作树内的官方插件与 harness-note/2 接替。保留历史设计理由和既有验收条款。"}
}
---
# 早期只读 NoteGraph 方案

## Problem

旧蓝图 JSON 与工程文档各自保存节点和关系，同一项目可能产生两份相互矛盾的结构。

## Decision

方案提出从原始 Note 生成图，视图只保存布局与选择。此后[模块投影](module.md)采用正式的 parent 和 module 声明，编辑进入受控的文件事务。

## Alternatives considered

继续双向同步 JSON 与 Markdown 需要解决两个写入来源的冲突。单向投影保留原始文档的版本历史。

## Acceptance criteria

- [ ] User toolbar exposes zero create/delete entries; the only edit entry focuses the chat turn and the queue panel is gone.
- [ ] Every note mutation in chat passes the native approval card with bounded preview; deletions require individual confirm and are rejected from bulk apply otherwise.
- [ ] A concurrent external edit during an agent apply is retried by the agent in-turn with chat narration; no user-facing conflict bar appears and the canvas converges on the watch rev bump.
- [ ] Agent lists and reads workspace notes wiki-style (index plus full text plus content search) with no approval prompts for reads.
- [ ] Exactly one module imports harness-core/harness-node; a note fixture upgrade (new kind or section) requires changes only in `note-to-blueprint.ts` plus golden snapshots.
- [ ] Unknown note values render in the invalid lane with adapter version badge; no unhandled throw reaches the canvas.

## Consequences

旧版只读画布约束不能用于判断当前插件是否支持修改。原始验收条款仅解释当时的方案。
