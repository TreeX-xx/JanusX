---
{
  "schema": "harness-note/2",
  "id": "b32f92b5-0256-5402-8a15-d19e9fa4db73",
  "kind": "decision",
  "lifecycle": "implemented",
  "created": "2026-09-15",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/939f0bcf-10ec-555f-bd6c-7fdf041c8047",
  "class": "feature",
  "extensions": {
    "r6Organization": {
      "sourcePath": ".agents/notes/2026-09-15-agent-note-user-memory-glance-surface-with-persona-cards-plus-badge--b32f92b5.md",
      "sourceHash": "69ea2b0ea0e1af4cfaa3f94da80921d5a0f9b08743179b1ed4cab5ebf0969284",
      "originalBodyHash": "58a3c276dbc6c2410f217d54e7a8857e11be072b77dad8982407e88dcb1517a6",
      "category": "formal",
      "reason": "Retains the source decision in implemented lifecycle; body documents User memory glance surface with persona cards plus badge. No age-based archival.",
      "edits": [
        "Rebased Markdown destination: ./2026-09-12-janus-agent-chat-alignment.md -> ./2026-09-12-janus-agent-chat-alignment--6813a52b.md",
        "Rebased Markdown destination: ../architecture/2026-09-03-knowledge-pipeline.md -> ./2026-09-03-knowledge-pipeline--dcc5e8a0.md",
        "Rebased Markdown destination: ../../proposed/feature/2026-09-14-assistant-chat-landing.md -> ./2026-09-14-assistant-chat-landing--10bb564c.md",
        "Rebased Markdown destination: ../../proposed/feature/2026-09-14-independent-knowledge-assistant.md -> ./2026-09-14-independent-knowledge-assistant--6e34d77d.md",
        "Rebased Markdown destination: ./2026-09-15-user-memory-tools-m3.md -> ./2026-09-15-user-memory-tools-m3--939f0bcf.md",
        "Rebased Markdown destination: ./2026-09-15-user-memory-m1.md -> ./2026-09-15-user-memory-m1--fd02d3bc.md",
        "Rebased Markdown destination: ./2026-09-15-user-recall-m2.md -> ./2026-09-15-user-recall-m2--dec987d8.md",
        "Removed redundant Agent Note title prefix",
        "Removed lifecycle duplicated by frontmatter"
      ],
      "baseline": {
        "revision": "d59d9a8808cf2e3a2f02520144d8371a20ebdf56",
        "path": ".agents/notes/implemented/feature/2026-09-15-user-memory-surface-m4.md",
        "sourceHash": "3007893ead3f6d5bc23b412d1429aceb893074cb4278e85b6d9022acc2df6b2b",
        "originalBodyHash": "9eaadec4997d896b6aa827ba91b36fbc3aba3e6c5cdc8cd49b7a4f72ad244069"
      }
    }
  },
  "updated": "2026-12-12T05:37:21.365Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/c1c04881-a2fb-430f-bc26-528027d0e5cf"
}
---
# 个人记忆概览与来源卡片

## Problem

用户需要快速核对当前画像、习惯和可追溯的来源。

## Decision

[概览服务](../../../src/main/knowledge/user-overview-service.ts)聚合个人信息，[画像视图](assistant-persona-layout.md)提供概览和深入阅读。展示范围随插件授权和个人数据可用性变化。

## Alternatives considered

让各张卡片自行查询原始文件会重复解析，并使不同视图的来源状态不一致。

## Consequences

概览只展示当前可用结果。纠正、遗忘和采集开关的效果仍由服务端控制。
