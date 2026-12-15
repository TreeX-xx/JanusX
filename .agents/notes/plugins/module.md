---
{
  "schema": "harness-note/2",
  "id": "922468ab-c0ff-48ba-bade-81041368ef9d",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-12-12",
  "updated": "2026-12-12T05:29:26.364Z",
  "moduleState": "implemented",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/b2e7f160-2d77-4cc4-8828-b9cf3e5d931a",
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"packages/plugin-sdk/src/manifest.ts","role":"entry"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/plugins/service.ts","role":"implementation"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/plugins/runtime.ts","role":"implementation"},
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/extensions/plugin-runtime.tsx",
      "role": "implementation"
    }
  ]
}
---

# 插件平台与市场

## Responsibility

宿主负责发现、校验、安装和停用插件，按清单和用户授权开放工作区、视图、命令、模型及后台服务。插件包声明要用的能力，具体业务由相应模块维护。

## Design

[SDK 清单](../../../packages/plugin-sdk/src/manifest.ts)约束贡献点、权限与入口。[分发服务](../../../src/main/plugins/distribution/)处理目录、包和版本，[插件服务](../../../src/main/plugins/service.ts)管理启用状态和授权。安装包、启用插件和授予项目访问是分开的操作。渲染端按贡献声明打开视图，主进程复核调用上下文。受信原生服务另有宿主准入条件。

[插件契约](plugin-contract-v1.md)说明视图、文档编辑与调用限制。[外部工具集成](integrations/module.md)记录可安装工具的运行依赖。[自动化](automations/module.md)和[托管仓库](repository/module.md)以市场包提供入口，服务留在宿主。[设计](design/module.md)依赖宿主预览与会话上下文。

[蓝图](../blueprint/module.md)、[个人画像](../knowledge/module.md)、[圆桌](../agent/roundtable/module.md)和 [SuperAgent](../agent/superagent/module.md)各自维护业务状态与数据。外部客户端通过 [WorkflowX](workflowx-plugin.md)访问工程规范和 Note。
