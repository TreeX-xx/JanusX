---
{
  "schema": "harness-note/2",
  "id": "bdd26e4e-8207-4c1f-8ea3-21f450ee7570",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-09-26",
  "class": "architecture",
  "tags": ["terminal","shell"],
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/b2e7f160-2d77-4cc4-8828-b9cf3e5d931a",
  "codeRefs": [
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/terminal/manager.ts",
      "symbol": "TerminalManager",
      "role": "entry"
    },
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/ipc/terminal-handlers.ts","role":"implementation"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/terminal/pty-driver.ts","role":"implementation"}
  ],
  "interfaces": [
    {"name":"TerminalManager","direction":"provides"},
    {
      "name": "AgentSessionRegistry",
      "direction": "needs",
      "provider": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/dc1aca7c-408f-406d-add4-ba78d556b662"
    }
  ],
  "relations": [],
  "updated": "2026-12-12T05:42:44.070Z",
  "moduleState": "partial"
}
---

# 终端运行与外部 CLI

## Responsibility

在已选运行环境中创建和管理 PTY，传递输入、输出、尺寸和退出状态。终端实例、原生对话和历史记录各有身份。

## Design

[TerminalManager](../../../src/main/terminal/manager.ts)管理实例和启动参数。本机由 [PTY 驱动](../../../src/main/terminal/pty-driver.ts)管理 node-pty 与 ConPTY。WSL 和 SSH 通过[远端 PTY](../../../src/main/terminal/remote-pty.ts)连接目标进程，断开桌面传输与停止进程分别处理。

[CLI 与 Shell 接入](cli/module.md)解析命令、登录、安装和 Hook。受支持的引擎可在[终端与对话](../workbench/conversation/module.md)间切换，续接由[会话模块](../sessions/module.md)核对原生历史。[通道投影](terminal-provider-collections.md)将模型配置传给相应引擎。状态通知与[上下文和用量](usage/module.md)独立采集。

### 终端背景

[背景图片与透明度](../workbench/appearance/requirements/terminal-background-image.md)只影响绘制。可视 PTY 声明 truecolor，区分桌面启动器继承的禁色变量和用户明确设置的命令环境。后台登录流程保留自己的输出环境。

## Acceptance criteria

以下保留 2026-09-26 文档整理的验收原文与勾选状态，供旧 Task 引用；其中篇数是当时快照，不是当前模块大小，新增工作也不强制改写历史 parent。

- [x] AC-1: 本域 22 篇直接子与 cc-switch 4 篇孙节点全部携带有效 parent，无孤儿。
- [ ] AC-2: archived 两篇（profile-switch、llm-sync）保持冻结，不复活不改写。
- [ ] AC-3: 新增终端工作引用本域定位，不再新建平铺孤儿。
