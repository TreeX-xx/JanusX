---
{
  "schema": "harness-note/2",
  "id": "cb7e75d4-4db1-4a7d-b321-6ea866df241c",
  "kind": "decision",
  "lifecycle": "implemented",
  "created": "2026-09-22",
  "class": "bug-fix",
  "relations": [],
  "extensions": {
    "r5Migration": {
      "sourceHash": "e3e1dd9b36ebd019b2dc918f6978100fb1fcab30cf9f52d135328e50c98c1802",
      "repairs": ["relations[0].reason"],
      "originalRelations": [
        {
          "type": "related-to",
          "target": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/7f0d3ec5-50e4-46df-85b4-f0b75e589df0",
          "reason": "The v3 slice renders card content; this slice makes the content arrive while the conversation runs"
        }
      ]
    },
    "r6Organization": {
      "sourcePath": ".agents/notes/2026-09-22-agent-note-session-change-events-on-conversation-writes--cb7e75d4.md",
      "sourceHash": "a535f5d771871bc2b70f036dacffb633becea64c6648476cc6bf56ac55206d7f",
      "originalBodyHash": "66b4461799b4bdd982abf0fdbbd9c34728789af1fd7e9816b2ff4f7f86dca404",
      "category": "formal",
      "reason": "Retains the source decision in implemented lifecycle; body documents Session change events on conversation writes. No age-based archival.",
      "edits": ["Removed redundant Agent Note title prefix"],
      "baseline": {
        "revision": "d59d9a8808cf2e3a2f02520144d8371a20ebdf56",
        "path": ".agents/notes/implemented/bug-fix/2026-09-22-session-change-events.md",
        "sourceHash": "a535f5d771871bc2b70f036dacffb633becea64c6648476cc6bf56ac55206d7f",
        "originalBodyHash": "66b4461799b4bdd982abf0fdbbd9c34728789af1fd7e9816b2ff4f7f86dca404"
      }
    }
  },
  "updated": "2026-12-12T05:32:43.864Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/0cb931e1-e33c-4e38-a9d9-9d652796d935"
}
---

# 会话写入与变更事件

## Problem

卡片摘要和回合内容更新频率不同。只在终端状态变化时刷新会使已打开的详情显示旧正文。

## Decision

[会话注册表](../../../../src/main/sessions/session-registry.ts)在记录变化后通知订阅者。详情按会话身份重新读取，列表按可见范围合并刷新，具体调度见[会话侧栏](session-open-stall.md)。

## Alternatives considered

轮询全部历史增加空闲读取，把所有正文塞进列表事件又会重复传输长会话。

## Consequences

事件用于触发读取，原始内容仍以会话记录和转录为准。外部 CLI 文件变化由[外部扫描](external-session-backfill.md)补充。
