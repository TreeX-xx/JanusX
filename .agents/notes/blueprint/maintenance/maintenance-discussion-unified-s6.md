---
{
  "schema": "harness-note/2",
  "id": "cb026d42-c260-5e79-a66f-e455228d6eaf",
  "kind": "decision",
  "lifecycle": "archived",
  "created": "2026-09-17",
  "class": "architecture",
  "extensions": {
    "r6Organization": {
      "sourcePath": ".agents/notes/2026-09-17-agent-note-maintenance-discussions-run-on-the-shared-turn--cb026d42.md",
      "sourceHash": "17eee7829db8346d4fb72f4c6b0749182e1c55d78d532b3d4a7f6ca6a618bcb7",
      "originalBodyHash": "2ec62bc107eedbd8d4a80fa3179c8ee8e4fc4ac12e74455c973fd364bfd389ee",
      "category": "formal",
      "reason": "Retains the source decision in implemented lifecycle; body documents Maintenance discussions run on the shared turn. No age-based archival.",
      "edits": [
        "Rebased Markdown destination: ../note://62b44166-82f0-41ff-838d-e2b02388ed06/8ed75baa-4671-48ef-bc3d-ac907558d49c -> ../../../janus-agentX/.agents/notes/implemented/architecture/2026-09-17-chat-turn-maintenance-hosting.md",
        "Removed redundant Agent Note title prefix",
        "Removed lifecycle duplicated by frontmatter"
      ],
      "baseline": {
        "revision": "d59d9a8808cf2e3a2f02520144d8371a20ebdf56",
        "path": ".agents/notes/implemented/architecture/2026-09-17-maintenance-discussion-unified-s6.md",
        "sourceHash": "17eee7829db8346d4fb72f4c6b0749182e1c55d78d532b3d4a7f6ca6a618bcb7",
        "originalBodyHash": "2ec62bc107eedbd8d4a80fa3179c8ee8e4fc4ac12e74455c973fd364bfd389ee"
      }
    }
  },
  "updated": "2026-12-12T05:34:14.308Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/a09981f4-1a94-42ce-9255-2e1127cfa37b",
  "disposition": {"reason":"旧桌面执行、蓝图原型和第一版接入方案已由工作树内的官方插件与 harness-note/2 接替。保留历史设计理由和既有验收条款。"}
}
---
# 旧蓝图讨论复用共享对话循环

## Problem

宿主维护面板曾自行实现消息、工具和取消，普通对话与蓝图讨论在失败恢复时出现差异。

## Decision

早期宿主复用单轮对话协议。当前讨论由[蓝图插件](module.md)承载，画布选择只确定上下文，普通讨论不写文件。

## Alternatives considered

保留两个独立执行循环会重复实现流式输出和停止逻辑。共享协议时仍需按项目和工作树隔离请求。

## Consequences

共享引擎仍可复用，原宿主面板的消息路由已退出。现行写入见[文件审批](blueprint-maintenance-approval-gap.md)。
