---
{
  "schema": "harness-note/2",
  "id": "1248d5f2-18ad-4bf8-a5f5-d2842eb41b2d",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-12-12",
  "updated": "2026-12-12T05:29:26.364Z",
  "moduleState": "implemented",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/6a56c301-3126-4dcc-80b6-cef918641f90",
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/project/index.ts","role":"entry"},
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/components/ProjectLauncher.tsx",
      "role": "implementation"
    }
  ]
}
---

# 项目配置与运行

## Responsibility

在当前项目或指定工作树发现可运行目标，维护启动配置、测试命令、运行进程与日志。

## Design

[项目服务](../../../../src/main/project/index.ts)连接项目识别、配置和进程管理。[启动面板](../../../../src/renderer/src/components/ProjectLauncher.tsx)使用当前目标的配置，运行时按启动时确定的目录执行。切换左栏项目不会迁移已有进程。

[配置助手](run-config-assistant-edit-tools.md)在受限工具范围内读取与提议修改，写入前核对目标和差异。保存配置、执行测试和启动项目分别触发。[运行配置界面](run-config-island-cards.md)与[运行列表](runtime-drawer-cards-resize.md)提供查看状态和停止的入口。
