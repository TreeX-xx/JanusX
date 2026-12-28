---
id: terminal-usage-footer
role: decision
state: confirmed
inputs:
  - src/main/terminal/output-speed.ts
  - src/main/terminal/claude-conversation.ts
  - src/main/ipc/terminal-handlers.ts
  - src/main/terminal/codex-conversation.ts
  - src/main/terminal/codex-quota.ts
  - src/main/terminal/codex-reported-quota.ts
  - tests/unit/codex-quota.test.ts
  - src/renderer/src/components/TerminalArea.tsx
  - src/renderer/src/components/TerminalUsageDetails.tsx
  - src/renderer/src/components/CodexQuotaIndicator.tsx
  - src/renderer/src/components/FooterUsagePopover.tsx
  - src/renderer/src/components/GeneralSettingsPanel.tsx
  - src/renderer/src/stores/conversation-preferences.ts
  - tests/unit/output-speed.test.ts
  - tests/unit/terminal-ipc-contract.test.ts
  - tests/e2e/output-speed.spec.ts
  - tests/e2e/terminal-usage.spec.ts
---
# 终端和会话共用底栏

两种视图共用 34px 底栏。左侧工作区入口打开用量抽屉，服务商和模型跟随当前会话。右侧圆环表示上下文已用比例，短条表示 Codex 各周期的剩余额度。两种读数方向相反，用不同图形区分。重置时间、倒计时和刷新操作放进浮层，避免常驻文字挤占工作区。

周期和数据来源沿用实际读数。项目区宽度不超过 580px 时只保留剩余比例最低的周期，浮层仍列出所有已上报周期。剩余额度低于 20% 使用警示色，低于 5% 使用危险色，始终保留数字。

使用本地代理时，Codex 底栏只展示当前线程上报的额度。手动刷新和自动更新都通过 `thread/read` 获取最新日志路径，不加载对话内容。分页文件须核对文件名和原生记录头中的线程身份。刷新后若没有新上报，保留原上报时间并提示用户。查询路径失败时，已有读数标为暂不可用。

悬停或键盘聚焦预览，单击固定。固定后经过相邻指示器不会切换浮层。再次单击、按 Esc 或点击外部可关闭。

## 正文输出速度

Codex 与 Claude 双视图会话默认在上下文圆环旁显示 `≈ tok/s` 读数，可在常规设置中关闭。项目区宽度不超过 680px 时仅在上下文浮层显示。浮层区分实时速度、本轮平均与上轮平均，缺少有效采样的项目省略。

主进程仅对当前原生会话、当前回合的助手正文增量做本地 o200k 分词估算。服务商分词方式和网络分批可能影响估值。推理、子智能体、工具输出和历史重放不参与，估值不入用量账本。每段首批文字建立时间和计数基线，至少有 250 毫秒可测时长才给出速度。实时速度取最近约 3 秒，回合均速按各段可测增量之和除以对应输出时长之和计算。

工具调用、等待审批和提问会暂停采样，连续 2 秒无输出后收起速度并分段。正常结束时若仍有输出读数，底栏短暂保留均速 3 秒。切换模型或原生会话时清除旧读数。仅可见底栏订阅速度，输出期间按 500 毫秒节流，空闲不保留刷新定时器。

固定时钟测试覆盖暂停、恢复、换绑和中断。浏览器用例覆盖窄窗、切换终端和偏好持久化。另用 Codex CLI 0.180.0 与 Claude Code 2.1.336 连接本地模拟服务，在约 40 tok/s 的正文流中插入 2.6 秒停顿，两个会话都在停顿时收起实时值，恢复后重新采样，结束后保留上轮均速。