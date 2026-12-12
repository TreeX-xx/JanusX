---
{
  "schema": "harness-note/2",
  "id": "ebf84c0f-b850-49d0-8d20-856779393161",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-12-12",
  "updated": "2026-12-12T05:29:26.364Z",
  "moduleState": "implemented",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/bdd26e4e-8207-4c1f-8ea3-21f450ee7570",
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/external-cli/service.ts","role":"entry"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/platform/cli-launch.ts","role":"implementation"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/workspace/remote-cli.ts","role":"implementation"}
  ]
}
---

# 外部 CLI 与 Shell 接入

## Responsibility

发现、安装和启动本机或目标环境中的命令行工具，管理 Shell 配置、引擎能力、原生登录和单次启动所需的适配。

## Design

[外部 CLI 服务](../../../../src/main/external-cli/service.ts)区分已发现命令、安装来源和可用性。[启动解析](../../../../src/main/platform/cli-launch.ts)在目标环境准备实际命令和参数。普通 Shell 使用[配置档](shell-profiles.md)，WSL 和 SSH 的工具由[远端入口](../../../../src/main/workspace/remote-cli.ts)在目标端解析。

[单次启动 Hook](terminal-hook-launch-isolation.md)只为对应实例提供状态信号。登录成功、模型可用和会话可恢复要分别判断。[模型连接](../../agent/models/module.md)负责通道投影，原生历史由[会话记录](../../sessions/records/module.md)读取。
