---
{
  "schema": "harness-note/2",
  "id": "dec987d8-570e-57f0-9694-3e2475a5a532",
  "kind": "decision",
  "lifecycle": "implemented",
  "created": "2026-09-15",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/fd02d3bc-6c00-5225-a0e2-c82b4cda740f",
  "class": "feature",
  "extensions": {
    "r6Organization": {
      "sourcePath": ".agents/notes/2026-09-15-agent-note-user-scope-recall-with-independent-budget-and-fusion-order--dec987d8.md",
      "sourceHash": "b3e6a1fc50146f274747d67b45f33011b8a1fcfe122095eaaaded6df8db4cc5f",
      "originalBodyHash": "bd92f54d77750166e9e3033b93586c248f290bfe28f9801561bb8644aa3f3257",
      "category": "formal",
      "reason": "Retains the source decision in implemented lifecycle; body documents User-scope recall with independent budget and fusion order. No age-based archival.",
      "edits": [
        "Rebased Markdown destination: ./2026-09-12-janus-agent-chat-alignment.md -> ./2026-09-12-janus-agent-chat-alignment--6813a52b.md",
        "Rebased Markdown destination: ../architecture/2026-09-03-knowledge-pipeline.md -> ./2026-09-03-knowledge-pipeline--dcc5e8a0.md",
        "Rebased Markdown destination: ../../proposed/feature/2026-09-14-assistant-chat-landing.md -> ./2026-09-14-assistant-chat-landing--10bb564c.md",
        "Rebased Markdown destination: ../../proposed/feature/2026-09-14-independent-knowledge-assistant.md -> ./2026-09-14-independent-knowledge-assistant--6e34d77d.md",
        "Rebased Markdown destination: ./2026-09-15-user-memory-m1.md -> ./2026-09-15-user-memory-m1--fd02d3bc.md",
        "Removed redundant Agent Note title prefix",
        "Removed lifecycle duplicated by frontmatter"
      ],
      "baseline": {
        "revision": "d59d9a8808cf2e3a2f02520144d8371a20ebdf56",
        "path": ".agents/notes/implemented/feature/2026-09-15-user-recall-m2.md",
        "sourceHash": "0ac83d0378c15c3a926dc26f3a6d1cedcbf9e12e8b8edf0e220bb38d478654d6",
        "originalBodyHash": "37be450661720c8f8fdd35e3252175b04ea9c23873d858c44ead7d16b5d097b7"
      }
    }
  },
  "updated": "2026-12-12T05:37:21.365Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/c1c04881-a2fb-430f-bc26-528027d0e5cf"
}
---
# 个人召回的来源、排序与预算

## Problem

用户可以跨项目使用同一偏好。召回需要控制输入长度，同时排除已遗忘或被纠正的内容。

## Decision

[召回服务](../../../src/main/knowledge/user-recall-service.ts)对个人事实、画像和可用事件执行 BM25 检索，考虑习惯强度和时间，在独立预算内返回可追溯的结果。宿主通过[插件端口](../../../src/main/personal-profile/port.ts)检查启用状态及对话召回开关。

## Alternatives considered

每轮注入全部画像会挤占当前对话的上下文。只做关键词搜索则容易把旧偏好和已替代的习惯同时带入。

## Consequences

没有可用召回时普通对话仍可继续。工程依据由[项目 Note](../blueprint/documents/module.md)提供，旧工程检索不再参与个人召回。
