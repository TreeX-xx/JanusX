---
{
  "schema": "harness-note/2",
  "id": "66bf1be8-fad7-5c9c-8048-4bbe0b665950",
  "kind": "decision",
  "lifecycle": "archived",
  "created": "2026-09-17",
  "class": "architecture",
  "extensions": {
    "r6Organization": {
      "sourcePath": ".agents/notes/2026-09-17-agent-note-maintenance-writes-land-through-the-harness-transaction--66bf1be8.md",
      "sourceHash": "09ba94dbb9cc037264de5f2ff9e5f7a1b1d757e5e1e71d456d0e188fdcef73ff",
      "originalBodyHash": "eb1e0988f411a459fa243cb276c365fe4888e3f4ac13a6be0cfa45d5db499fa9",
      "category": "formal",
      "reason": "Retains the source decision in implemented lifecycle; body documents Maintenance writes land through the harness transaction. No age-based archival.",
      "edits": [
        "Rebased Markdown destination: 2026-09-17-maintenance-discussion-unified-s6.md -> ./2026-09-17-maintenance-discussion-unified-s6--cb026d42.md",
        "Rebased Markdown destination: 2026-09-17-maintenance-discussion-unified-s6.md -> ./2026-09-17-maintenance-discussion-unified-s6--cb026d42.md",
        "Rebased Markdown destination: 2026-09-17-maintenance-harness-guard-s6.md -> ./2026-09-17-maintenance-harness-guard-s6--2b73dd7d.md",
        "Removed redundant Agent Note title prefix",
        "Removed lifecycle duplicated by frontmatter"
      ],
      "baseline": {
        "revision": "d59d9a8808cf2e3a2f02520144d8371a20ebdf56",
        "path": ".agents/notes/implemented/architecture/2026-09-17-maintenance-harness-apply-s6.md",
        "sourceHash": "dd74932410a70a335d4ab0a831291376b51fdbd1f1af911e5721181dd4b0ba06",
        "originalBodyHash": "1a7db0387cd9d0ce0af3e713072666fe4b7791fd775c09ccbc6c229c1155f366"
      }
    }
  },
  "updated": "2026-12-12T05:34:14.308Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/a09981f4-1a94-42ce-9255-2e1127cfa37b",
  "disposition": {"reason":"旧桌面执行、蓝图原型和第一版接入方案已由工作树内的官方插件与 harness-note/2 接替。保留历史设计理由和既有验收条款。"}
}
---
# 旧宿主的维护写入与保护条件

## Problem

早期宿主需要把提案中的节点变更落到多个 Note，同时防止审批前后的外部修改被覆盖。

## Decision

旧版在主进程校验目标、差异和源哈希，再统一提交。蓝图插件现通过[维护服务](module.md)和共享 Note 事务处理确认写入。

## Alternatives considered

将节点操作直接用于文件写入，无法展示同一文档的最终变化。文件级预览能让用户核对实际范围。

## Consequences

旧审计查询和通用撤销入口已退出。建议修复的撤回与复核由[审核服务](../review/module.md)单独处理。
