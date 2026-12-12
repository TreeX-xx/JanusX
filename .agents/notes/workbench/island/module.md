---
{
  "schema": "harness-note/2",
  "id": "79376f00-68e9-4883-9b41-04be2942d8a8",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-12-12",
  "updated": "2026-12-12T05:29:28.721Z",
  "moduleState": "implemented",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/19cd1394-b2cb-4819-8fde-5f12de16574c",
  "codeRefs": [
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/components/janus/JanusIsland.tsx",
      "role": "entry"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/components/janus/IslandNotificationCenter.tsx",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/notifications/agent-notifier.ts",
      "role": "implementation"
    }
  ]
}
---

# Janus 交互与通知

## Responsibility

维护标题栏 Island、快捷提问、完整聊天、角色外观与桌宠。将运行、审批和通知事件呈现给用户。

## Design

[Island](../../../../src/renderer/src/components/janus/JanusIsland.tsx)协调紧凑和展开状态，[通知中心](../../../../src/renderer/src/components/janus/IslandNotificationCenter.tsx)展示待处理事件。主进程[通知服务](../../../../src/main/notifications/agent-notifier.ts)决定桌面提示的投递。通知关闭、界面折叠和终止进程是不同操作。

[角色与动效](island-hifi-optimized-alignment.md)维护状态切换，[桌宠](ideas/janus-functional-character.md)维护形象与交互。[圆桌](../../agent/roundtable/module.md)、[备忘录](../../knowledge/memo/module.md)和 [SuperAgent](../../agent/superagent/module.md)持有各自的业务记录。
