---
id: terminal-usage-footer
role: decision
state: confirmed
inputs:
  - src/main/terminal/codex-conversation.ts
  - src/main/terminal/codex-quota.ts
  - src/main/terminal/codex-reported-quota.ts
  - tests/unit/codex-quota.test.ts
  - src/renderer/src/components/TerminalArea.tsx
  - src/renderer/src/components/TerminalUsageDetails.tsx
  - src/renderer/src/components/CodexQuotaIndicator.tsx
  - src/renderer/src/components/FooterUsagePopover.tsx
  - tests/e2e/terminal-usage.spec.ts
---
# 终端和会话共用底栏

两种视图共用 34px 底栏。左侧工作区入口打开用量抽屉，服务商和模型跟随当前会话。右侧圆环表示上下文已用比例，短条表示 Codex 各周期的剩余额度。两种读数方向相反，用不同图形区分。重置时间、倒计时和刷新操作放进浮层，避免常驻文字挤占工作区。

周期和数据来源沿用实际读数。项目区宽度不超过 580px 时只保留剩余比例最低的周期，浮层仍列出所有已上报周期。剩余额度低于 20% 使用警示色，低于 5% 使用危险色，始终保留数字。

使用本地代理时，Codex 底栏只展示当前线程上报的额度。手动刷新和自动更新都通过 `thread/read` 获取最新日志路径，不加载对话内容。分页文件须核对文件名和原生记录头中的线程身份。刷新后若没有新上报，保留原上报时间并提示用户。查询路径失败时，已有读数标为暂不可用。

悬停或键盘聚焦预览，单击固定。固定后经过相邻指示器不会切换浮层。再次单击、按 Esc 或点击外部可关闭。