---
{
  "schema": "harness-note/2",
  "id": "e782007f-d07b-4f60-be32-63d1b22ec1f8",
  "kind": "decision",
  "lifecycle": "implemented",
  "created": "2026-09-22",
  "class": "feature",
  "relations": [
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/cb7e75d4-4db1-4a7d-b321-6ea866df241c"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/36a4c7d5-fc0f-4436-9fc0-f925ef8fc4f7"}
  ],
  "extensions": {
    "r5Migration": {
      "sourceHash": "88deb4f3f228b1fc32b093850ecb7bd1360192bc4cb666513fa2d554f22a5eda",
      "repairs": ["relations[0].reason","relations[1].reason"],
      "originalRelations": [
        {
          "type": "related-to",
          "target": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/7f0d3ec5-50e4-46df-85b4-f0b75e589df0",
          "reason": "The v3 slice fills the split checkpoint section with content; this slice removes the split and binds strips to turns per HiFi v5"
        },
        {
          "type": "related-to",
          "target": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/bb3ef36c-f74e-4589-98c7-601f8823d367",
          "reason": "The migration assigns checkpoint detail and review-gated restore to session cards; this slice keeps that ownership while changing the presentation"
        }
      ]
    },
    "r6Organization": {
      "sourcePath": ".agents/notes/2026-09-22-agent-note-session-unified-timeline-with-modal-diff-per-hifi-v5--e782007f.md",
      "sourceHash": "6493fcde61173bb010af9bf73a491318a332bee1afb01467544c372526600942",
      "originalBodyHash": "560c69e6046c66042af101df775b585739bd623e0fc62c6dbaaa2af46e667e21",
      "category": "formal",
      "reason": "Retains the source decision in implemented lifecycle; body documents Session unified timeline with modal diff per HiFi v5. No age-based archival.",
      "edits": ["Removed redundant Agent Note title prefix"],
      "baseline": {
        "revision": "d59d9a8808cf2e3a2f02520144d8371a20ebdf56",
        "path": ".agents/notes/implemented/feature/2026-09-22-session-timeline-v5.md",
        "sourceHash": "6493fcde61173bb010af9bf73a491318a332bee1afb01467544c372526600942",
        "originalBodyHash": "560c69e6046c66042af101df775b585739bd623e0fc62c6dbaaa2af46e667e21"
      }
    }
  },
  "updated": "2026-12-12T05:32:43.864Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/0cb931e1-e33c-4e38-a9d9-9d652796d935"
}
---

# 会话时间线与按需阅读

## Problem

长会话需要快速定位到某轮输入与回复，同时避免列表一次加载所有正文。

## Decision

[会话面板](../../../../src/renderer/src/components/SessionPanel.tsx)选择目标会话，按[窗口化阅读](session-windowed-reading.md)加载内容。[回合正文](session-conversation-content.md)与状态按会话身份关联，历史详情复用[最近会话阅读器](../../../../src/renderer/src/components/RecentSessionReader.tsx)。

## Alternatives considered

每张会话卡都展开完整正文会放大首屏读取量。把旧文件检查点作为时间轴又会漏掉无快照的回合。

## Consequences

查看历史不启动终端。只有显式续接才会进入[原生恢复检查](session-resume-detail.md)。
