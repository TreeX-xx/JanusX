---
id: terminal-cli
role: module
state: confirmed
inputs:
  - src/main/external-cli/service.ts
  - src/main/platform/cli-launch.ts
---
# 外部 CLI 与 Shell

发现、安装和启动本机或目标环境中的命令行工具，管理 Shell 配置、引擎能力、原生登录和单次启动所需的适配。

## 启动流程
<!-- weave: architecture id=structure -->

先在目标环境解析命令和参数，再按引擎能力准备单次启动所需的配置。普通 Shell 使用配置档。发现命令、登录成功、模型可用和会话可恢复各自核验。
