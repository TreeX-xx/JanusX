---
id: terminal-cli-hooks
role: decision
state: confirmed
inputs:
  - tests/unit/codex-conversation-cli.test.ts
---
# 按单次启动接入引擎事件

适配器根据引擎能力准备单次启动参数和配置。发送器、扩展与 runner 由当前配置目录统一管理，新建、预热和恢复共用准备逻辑。Janus 和 Pi 通过事件桥更新运行状态与通知。用量由[会话扫描](../usage/ledger.md)独立计算。
