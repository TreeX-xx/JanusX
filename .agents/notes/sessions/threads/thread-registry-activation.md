---
{
  "schema": "harness-note/2",
  "id": "d9f1d453-d9cc-5fba-8655-6ac51f3cb75c",
  "kind": "decision",
  "lifecycle": "implemented",
  "created": "2026-09-18",
  "class": "architecture",
  "extensions": {
    "r6Organization": {
      "sourcePath": ".agents/notes/2026-09-18-agent-note-thread-registry-with-activation-and-confirmed-close--d9f1d453.md",
      "sourceHash": "5468c18b4366befe3b5835314bcd292e085a4c9c927b943ad053c991d3dfe910",
      "originalBodyHash": "d0471cd506ded09335e0038d67f9a79bac017d7ffd869a33c25f145af95382f9",
      "category": "formal",
      "reason": "Retains the source decision in implemented lifecycle; body documents Thread registry with activation and confirmed close. No age-based archival.",
      "edits": [
        "Rebased Markdown destination: ../../archived/architecture/2026-09-18-thread-close-confirmation.md -> ./2026-09-18-thread-close-confirmation--abb1ccb3.md",
        "Removed redundant Agent Note title prefix",
        "Removed lifecycle duplicated by frontmatter"
      ],
      "baseline": {
        "revision": "d59d9a8808cf2e3a2f02520144d8371a20ebdf56",
        "path": ".agents/notes/implemented/architecture/2026-09-18-thread-registry-activation.md",
        "sourceHash": "753c14664990133198900ac3a4e474e9152bc66ef2604c7e500fac71c39a9f48",
        "originalBodyHash": "029490d0ce859af7f4c141394dd0c96f5adc09e787412bde4982aaf588258daf"
      }
    }
  },
  "updated": "2026-12-08T16:49:24Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/0fc34aee-911c-44f3-b873-a1272d93631a"
}
---

# 历史 Task 线程的列举与读取

## Problem

一次运行结束后，后续修复可能还需要它的尝试记录与模型端点。执行状态和线程生命周期需要分别维护。

## Decision

桌面从本地运行记录与 thread.json 列出线程。读取详情返回已有尝试、回执引用和模型信息。只有运行记录时，返回 hasThread 为 false 和空历史，保留仓库现状。

## Alternatives considered

直接读取原文件可避免引入第二份线程索引。

## Consequences

桌面通过[执行记录读取](../../../../src/main/harness/execution-adapter.ts)与[历史 IPC](../../../../src/main/ipc/harness-handlers.ts)访问原始数据。执行器退役后，打开历史不会恢复模型、重新派工或删除文件。
