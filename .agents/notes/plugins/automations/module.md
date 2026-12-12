---
{
  "schema": "harness-note/2",
  "id": "8e35884c-7ba6-413f-af9b-180625335523",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-12-12",
  "updated": "2026-12-12T17:39:36.158Z",
  "moduleState": "implemented",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/922468ab-c0ff-48ba-bade-81041368ef9d",
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"plugins/automations/manifest.json","role":"entry"},
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/extensions/plugin-runtime.tsx",
      "role": "implementation"
    },
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/automations/service.ts","role":"implementation"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/automations/executors.ts","role":"implementation"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/automations/host.ts","role":"implementation"}
  ]
}
---

# 自动化与提醒

## Responsibility

管理提醒、定时 Agent、Git 分支审查和本地文件夹的增量审查与汇总。对话工具可以起草配置，用户保存并启用后才进入调度。

## Design

[市场清单](../../../../plugins/automations/manifest.json)声明工作区工具入口。[宿主视图注册](../../../../src/renderer/src/extensions/plugin-runtime.tsx)识别官方包，打开应用级单实例面板。用户切换项目时，已保存的审查计划仍按选定的工作区执行。一个计划可以同时选择 Git 分支和没有仓库的本地文件夹。通过 `#自动化` 可起草一组共享周期与步骤的审查目标，用户在面板确认后保存或启用。每个目标独立记录进度，按批次汇总结果。

[自动化服务](../../../../src/main/automations/service.ts)保存定义和运行记录，按触发时间或手动请求调度。[执行器](../../../../src/main/automations/executors.ts)处理审查任务，[宿主](../../../../src/main/automations/host.ts)负责通知、界面事件和退出清理。简单提醒无需模型。桌面关闭后没有常驻调度承诺。执行范围、游标和重复触发的处理见[自动化设计](automation-platform.md)。
