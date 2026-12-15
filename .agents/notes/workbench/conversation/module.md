---
{
  "schema": "harness-note/2",
  "id": "6ed59dc7-d4eb-4a6a-a46c-b08f2c086614",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-12-12",
  "updated": "2026-12-12T05:29:26.364Z",
  "moduleState": "implemented",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/19cd1394-b2cb-4819-8fde-5f12de16574c",
  "codeRefs": [
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/components/AgentSessionPane.tsx",
      "role": "entry"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/components/AgentComposer.tsx",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/shared/conversation-capabilities.ts",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/terminal/conversations.ts",
      "role": "implementation"
    }
  ]
}
---

# 终端对话与消息交互

## Responsibility

让同一个原生会话在终端和结构化对话之间切换。输入、审批、历史和工具结果按引擎能力展示，切换视图保留会话归属。

## Design

[会话面板](../../../../src/renderer/src/components/AgentSessionPane.tsx)和[输入区](../../../../src/renderer/src/components/AgentComposer.tsx)消费[能力声明](../../../../src/shared/conversation-capabilities.ts)。[主进程适配器](../../../../src/main/terminal/conversations.ts)分派原生命令、后续输入和审批，恢复时由[记录服务](../../sessions/records/module.md)校验历史与目标目录。

跨工作区分屏时草稿和待回答的问题跟随各自会话。回复中的计划、文件差异和工作过程按轮次展示。可用命令和历史恢复差异见[终端与对话双视图](terminal-dialog-dual-mode.md)，工具调用与过程折叠见[工作时间线](requirements/chat-work-timeline.md)。
