---
id: terminal-usage-context
role: decision
state: confirmed
inputs:
  - src/main/runtime-telemetry/history.ts
  - src/main/runtime-telemetry/coordinator.ts
  - src/main/runtime-telemetry/session-attribution.ts
  - src/main/terminal/claude-conversation.ts
  - src/renderer/src/lib/runtime-telemetry.ts
  - src/renderer/src/components/TerminalUsageDetails.tsx
  - tests/unit/runtime-telemetry-history.test.ts
  - tests/unit/runtime-telemetry-attribution.test.ts
  - tests/unit/claude-conversation-cli.test.ts
  - tests/e2e/terminal-usage.spec.ts
---
# 模型与上下文读数的生命周期

按引擎解析 Claude、OpenCode、Janus 和 Pi 的模型、窗口上限与占用。切换模型或更换原生会话时重新确认归属，缺失上限时保留未知，避免沿用前一会话的百分比。

## Claude 的会话归属与窗口

受管 Claude 对话由原生连接确认会话 ID 和配置目录。转录尚未写入时只采用该连接报告的模型，避免把全局默认值当作本轮模型。普通终端按工作目录和活动时间关联，目录名中的标点可能映射到同一个连字符，有原始工作目录时需再核对。

Claude 进入和退出 worktree 时会移动主转录。先按完整会话文件名在当前项目中查找，缺失时只检查同一项目根和其 Claude worktree。多个候选或文件内 ID 不符时不归属。确认后更新会话记录中的转录路径。运行状态仍由原生对话事件和 Hook 驱动。

上下文占用取最近一次有效请求的输入、缓存读取和缓存写入之和。自定义路由缺少可信窗口上限时，底栏显示已用 token 数，悬浮查看精确值。收到窗口上限后再显示百分比。切换模型时清除旧上限。
