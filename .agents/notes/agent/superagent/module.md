---
{
  "schema": "harness-note/2",
  "id": "9e09b6ee-a381-4368-94eb-1c5e5b58a9c7",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-12-12",
  "updated": "2026-12-12T18:40:43.200Z",
  "moduleState": "partial",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/95ec5f71-33e3-4f71-aa05-d3e725c33b10",
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"plugins/superagent/src/entry.ts","role":"entry"},
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/janus/superagent/desktop-service.ts",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/janus/superagent/workers.ts",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/janus/superagent/scheduler.ts",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/janus/superagent/environments.ts",
      "role": "implementation"
    }
  ]
}
---

# SuperAgent 与受管 Worker

## Responsibility

可选的 SuperAgent 插件协调多个项目的输入、工作项和 Worker。每次派工都要绑定获准的项目目录、执行身份与工作环境。

## Design

[插件入口](../../../../plugins/superagent/src/entry.ts)提供协调和设置能力。[桌面服务](../../../../src/main/janus/superagent/desktop-service.ts)承接偏好、工作区目录和预览，共享引擎处理[调度](superagent-scheduling.md)及[原生线程投递](superagent-workers.md)。停用插件后普通 Janus 对话仍可独立使用。

输入先持久化，再按容量和环境约束调度。项目间的工作目录、审批与会话历史独立。隔离工作树和受控 Git 操作见[环境](superagent-environments.md)。运行中断后按[生命周期](superagent-lifecycle.md)恢复，重启应用本身不授权重放有副作用的操作。[验收记录](superagent-verification.md)保留真实引擎和平台限制。

从 [Workers 待处理区](superagent-interface.md#多输入话题与调度)可以回到已退出实例的原报告。桌面主进程核对报告、队列与执行登记并独立保存通知回执。重启补回提醒时不启动 Worker。
