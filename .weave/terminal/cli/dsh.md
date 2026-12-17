---
id: terminal-cli-dsh
role: decision
state: confirmed
inputs:
  - src/main/external-cli/tool-registry.ts
  - src/main/janus-runner/parsers/dsh-parser.ts
---
# DSH 的终端与可信信号

DSH 复用外部工具注册、PTY 和无界面子进程入口。分别检测 CLI 与交互界面依赖。只采用原生事件可证明的成功、审批和用量，缺失时保留未知状态。
