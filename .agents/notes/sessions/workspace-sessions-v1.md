---
{
  "schema": "harness-note/2",
  "id": "b3704d91-c17d-4492-ae71-a44cfec8bbd7",
  "kind": "decision",
  "lifecycle": "implemented",
  "created": "2026-09-21",
  "class": "feature",
  "relations": [
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/c23ebb35-2d89-4c56-8dee-03bb7e277a22"}
  ],
  "extensions": {
    "r5Migration": {
      "sourceHash": "015af5a52f9c2a5285ea98cecb94c17476f310e1bf6c7d51faf5851017a3d771",
      "repairs": ["relations[0].reason"],
      "originalRelations": [
        {
          "type": "related-to",
          "target": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/c23ebb35-2d89-4c56-8dee-03bb7e277a22",
          "reason": "V1 delivery of the workspace session requirement"
        }
      ]
    },
    "r6Organization": {
      "sourcePath": ".agents/notes/2026-09-21-agent-note-workspace-session-cards-with-rebuilt-checkpoints-and-continue--b3704d91.md",
      "sourceHash": "3fcea8b419331a03851fc3c9faf9fca0b58793dcf5b290d6070910b07bf4d282",
      "originalBodyHash": "cae6593f7eefbac86a90d6ae98aaff194efd195a5db1d78f419c6b0ffa3ae82a",
      "category": "formal",
      "reason": "Retains the source decision in implemented lifecycle; body documents Workspace session cards with rebuilt checkpoints and continue. No age-based archival.",
      "edits": ["Removed redundant Agent Note title prefix"],
      "baseline": {
        "revision": "d59d9a8808cf2e3a2f02520144d8371a20ebdf56",
        "path": ".agents/notes/implemented/feature/2026-09-21-workspace-sessions-v1.md",
        "sourceHash": "3fcea8b419331a03851fc3c9faf9fca0b58793dcf5b290d6070910b07bf4d282",
        "originalBodyHash": "cae6593f7eefbac86a90d6ae98aaff194efd195a5db1d78f419c6b0ffa3ae82a"
      }
    }
  },
  "updated": "2026-12-12T05:32:43.864Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/dc1aca7c-408f-406d-add4-ba78d556b662"
}
---

# 工作区会话卡片与续接边界

## Problem

终端实例会随进程退出而消失，用户仍需找到历史记录、浏览最近内容并继续工作。

## Decision

会话由[注册表](../../../src/main/sessions/session-registry.ts)管理。卡片展示会话身份、最近活动和内容预览，详情按需读取。续接先核对提供方身份和实际目录，缺少原生支持时按[交接规则](records/session-resume-detail.md)处理。

## Alternatives considered

只用终端 ID 无法定位已关闭的会话。同一目录内可能有多条独立历史，也不能只靠工作目录推断原生线程。

## Consequences

会话续接不恢复文件。早期卡片上的[文件检查点](checkpoints/module.md)已退出。回合差异和转录仍可独立查看，界面约定见[会话展示](records/session-card-surface.md)。
