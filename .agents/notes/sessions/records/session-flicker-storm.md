---
{
  "schema": "harness-note/2",
  "id": "3f2c9a41-7e6b-4f2a-b913-5d0c8e71a4f6",
  "kind": "decision",
  "lifecycle": "implemented",
  "created": "2026-09-22",
  "class": "bug-fix",
  "relations": [
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/cb7e75d4-4db1-4a7d-b321-6ea866df241c"}
  ],
  "extensions": {
    "r5Migration": {
      "sourceHash": "69a7d44797817caa5315fc7e84a2cdc4db95de5858dda8897ef3f746b0629c82",
      "repairs": ["relations[0].reason"],
      "originalRelations": [
        {
          "type": "related-to",
          "target": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/cb7e75d4-4db1-4a7d-b321-6ea866df241c",
          "reason": "Per-write session:event emission from that slice meets uncoalesced scan imports and an unthrottled panel here, producing the event storm this fix collapses"
        }
      ]
    },
    "r6Organization": {
      "sourcePath": ".agents/notes/2026-09-22-agent-note-session-card-flicker-from-the-external-scan-event-storm--3f2c9a41.md",
      "sourceHash": "ccef339d98ec67b4ecc5b5746ed96c7be5511ee9e74e969840f874283893d724",
      "originalBodyHash": "b74b37f039b39a796b53df66f91f583064f962193b1207253a6aa70048665e8d",
      "category": "formal",
      "reason": "Retains the source decision in implemented lifecycle; body documents Session card flicker from the external-scan event storm. No age-based archival.",
      "edits": ["Removed redundant Agent Note title prefix"],
      "baseline": {
        "revision": "d59d9a8808cf2e3a2f02520144d8371a20ebdf56",
        "path": ".agents/notes/implemented/bug-fix/2026-09-22-session-flicker-storm.md",
        "sourceHash": "4be700076cf45fba41f5a61eec8095d6bcfcb4f9ab75717e4d79cde08f031392",
        "originalBodyHash": "3bc661c57be7d64e4e28a5076504c92445e164c8b12efa3959a7340d0220e034"
      }
    }
  },
  "updated": "2026-12-12T05:42:42.058Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/0cb931e1-e33c-4e38-a9d9-9d652796d935"
}
---

# 外部扫描期间的会话卡片刷新

## Problem

一次扫描可能发现多条会话或连续更新摘要，逐条重载列表会造成卡片闪动。

## Decision

扫描期间合并列表变化，进行中的同类扫描共享结果。已显示的摘要在后台刷新期间继续保留。新输入与回合结束仍通过[会话事件](session-change-events.md)刷新。

## Alternatives considered

每次都显示加载态可以提示工作正在进行，却会反复打断阅读。完全停止刷新又会漏掉外部 CLI 的变化。

## Consequences

后台更新后列表可能因最近活动重新排序。可见性与切换时的补查规则见[渐进显示](session-open-stall.md)。
