---
{
  "schema": "harness-note/2",
  "id": "fd02d3bc-6c00-5225-a0e2-c82b4cda740f",
  "kind": "decision",
  "lifecycle": "implemented",
  "created": "2026-09-15",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/6e34d77d-edb9-4181-8ff1-dd18e6804539",
  "class": "feature",
  "extensions": {
    "r6Organization": {
      "sourcePath": ".agents/notes/2026-09-15-agent-note-user-memory-m1-storage-with-ttl-harvest-and-aggregator-skelet--fd02d3bc.md",
      "sourceHash": "8200578c10c9129f381f341745d42e46f987bb3bd8fdfc457438e1c986e0750d",
      "originalBodyHash": "aef9890841187fc582f8a2dc849e5d1a6810656a7257fd2d5a56ce3572a545ff",
      "category": "formal",
      "reason": "Retains the source decision in implemented lifecycle; body documents User memory M1 storage with TTL harvest and aggregator skeleton. No age-based archival.",
      "edits": [
        "Rebased Markdown destination: ../architecture/2026-09-03-knowledge-pipeline.md -> ./2026-09-03-knowledge-pipeline--dcc5e8a0.md",
        "Rebased Markdown destination: ../../proposed/feature/2026-09-14-assistant-chat-landing.md -> ./2026-09-14-assistant-chat-landing--10bb564c.md",
        "Rebased Markdown destination: ../../proposed/feature/2026-09-14-independent-knowledge-assistant.md -> ./2026-09-14-independent-knowledge-assistant--6e34d77d.md",
        "Removed redundant Agent Note title prefix",
        "Removed lifecycle duplicated by frontmatter"
      ],
      "baseline": {
        "revision": "d59d9a8808cf2e3a2f02520144d8371a20ebdf56",
        "path": ".agents/notes/implemented/feature/2026-09-15-user-memory-m1.md",
        "sourceHash": "673e95452cc3c9e21578d04e710b6b0cd566187c97a69fea18e0aad1c1f3590c",
        "originalBodyHash": "e0c398c9cfd0ccca24251a46e532d45f9df188b4f6d4051dda688bd906f467e9"
      }
    }
  },
  "updated": "2026-12-12T05:37:21.365Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/c1c04881-a2fb-430f-bc26-528027d0e5cf"
}
---
# 个人画像、事实与事件存储

## Problem

长期偏好与短期事件的保留周期不同。每个项目各存一份画像，会让用户在不同会话中重复确认同一偏好。

## Decision

[画像服务](../../../src/main/knowledge/user-profile-service.ts)维护个人快照，[事件服务](../../../src/main/knowledge/user-episode-service.ts)维护有保留期的来源。候选和已确认事实分开处理，个人数据由[插件](personal-profile-plugin-migration.md)初始化和持有。

## Alternatives considered

只保留最新画像会丢失来源，永久保留完整会话又会放大存储和纠正成本。

## Consequences

清理短期事件必须尊重已确认事实、纠正和遗忘记录。后续容量与回收方案见[存储设计](personal-memory-storage.md)。
