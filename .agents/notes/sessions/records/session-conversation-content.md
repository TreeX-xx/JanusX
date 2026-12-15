---
{
  "schema": "harness-note/2",
  "id": "36a4c7d5-fc0f-4436-9fc0-f925ef8fc4f7",
  "kind": "decision",
  "lifecycle": "implemented",
  "created": "2026-09-22",
  "class": "feature",
  "relations": [
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/cb7e75d4-4db1-4a7d-b321-6ea866df241c"}
  ],
  "extensions": {
    "r5Migration": {
      "sourceHash": "1f5a38fef6b9309c1bfac82c60b8581d9deda2ba3d2846d0354920f8023dd9b9",
      "repairs": ["relations[0].reason","relations[1].reason"],
      "originalRelations": [
        {
          "type": "related-to",
          "target": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/cb7e75d4-4db1-4a7d-b321-6ea866df241c",
          "reason": "Change events deliver fresh summaries; this slice gives the timeline durable per-turn prose to display"
        },
        {
          "type": "related-to",
          "target": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/7f0d3ec5-50e4-46df-85b4-f0b75e589df0",
          "reason": "The v3 slice keeps answers status-only for lack of prose; this slice supplies the prose source"
        }
      ]
    },
    "r6Organization": {
      "sourcePath": ".agents/notes/2026-09-22-agent-note-session-conversation-content-from-turn-snapshot-plus-transcri--36a4c7d5.md",
      "sourceHash": "1f0ed50babe25c418265e3b73b930ad42d5dc74e325128f6c0d65ec07a3c0d2c",
      "originalBodyHash": "282c72c0a113367379a45750b5a6605f6e483fc9d79c81308366eb9be0f7ea81",
      "category": "formal",
      "reason": "Retains the source decision in implemented lifecycle; body documents Session conversation content from turn snapshot plus transcript excerpt. No age-based archival.",
      "edits": ["Removed redundant Agent Note title prefix"],
      "baseline": {
        "revision": "d59d9a8808cf2e3a2f02520144d8371a20ebdf56",
        "path": ".agents/notes/implemented/feature/2026-09-22-session-conversation-content.md",
        "sourceHash": "1f0ed50babe25c418265e3b73b930ad42d5dc74e325128f6c0d65ec07a3c0d2c",
        "originalBodyHash": "282c72c0a113367379a45750b5a6605f6e483fc9d79c81308366eb9be0f7ea81"
      }
    }
  },
  "updated": "2026-12-12T05:32:43.864Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/0cb931e1-e33c-4e38-a9d9-9d652796d935"
}
---

# 回合正文与转录来源

## Problem

终端回合信号可能只有状态，历史转录可能晚于列表写入，也可能在外部 CLI 中产生。

## Decision

[转录解析](session-content-truth-kernel.md)按提供方身份和回合边界组织用户输入、回复和过程信息。详情通过[转录读取器](../../../../src/main/sessions/transcript-reader.ts)读取可用正文。

## Alternatives considered

屏幕缓冲区包含控制序列和重绘，不能稳定代表完整对话。只有卡片摘要也无法还原消息顺序。

## Consequences

详情读取与[状态变更](session-change-events.md)独立。权限不足、来源缺失和解析失败需要保留各自原因。旧文件还原点不参与回合正文的选择。
