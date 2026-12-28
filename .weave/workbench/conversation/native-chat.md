---
id: workbench-conversation-native-chat
state: confirmed
inputs:
  - src/main/notifications/agent-hook-coordinator.ts
  - src/main/ipc/terminal-handlers.ts
  - tests/unit/agent-hook-coordinator.test.ts
  - tests/e2e/desktop-codex-conversation.spec.ts
  - src/renderer/src/components/AgentSessionPane.tsx
  - src/renderer/src/components/ConversationRequest.tsx
  - src/renderer/src/components/ConversationQuestions.tsx
  - src/renderer/src/components/ConversationAnswers.tsx
  - src/renderer/src/components/AgentComposer.tsx
  - src/main/terminal/codex-conversation.ts
  - src/main/terminal/codex-approvals.ts
  - scripts/engine-directory-reads.mjs
  - src/main/terminal/claude-conversation.ts
  - src/main/terminal/claude-mod.js
  - src/main/terminal/claude-approvals.ts
  - src/renderer/src/components/ConversationApprovalChoices.tsx
  - tests/unit/codex-approvals.test.ts
  - tests/unit/claude-conversation.test.ts
  - tests/unit/claude-macos-dialog-cli.test.ts
  - tests/e2e/conversation-notices.spec.ts
  - src/main/terminal/codex-prediction.ts
  - src/renderer/src/components/useCodexPrediction.ts
  - src/renderer/src/components/ConversationInput.tsx
  - tests/e2e/codex-prediction.spec.ts
  - tests/unit/codex-conversation-cli.test.ts
  - src/shared/conversation-display.ts
  - tests/e2e/conversation-questions.spec.ts
  - src/shared/conversation-capabilities.ts
  - src/main/terminal/conversations.ts
  - tests/unit/codex-conversation.test.ts
---
# 终端和对话共用原生会话

切换视图时保留原生会话，模型调用仍由原引擎承载。按引擎支持情况提供输入、取消、审批、历史和命令。

## 控制链路
<!-- weave: architecture id=control -->

把视图操作路由到已绑定终端和原生会话，执行前重新核对身份。控制链路失去归属时保留原终端入口，并标出暂不可用的动作。待答问题与草稿归属于原会话，切换窗格后不能代答其他请求。

## 对话内嵌审批与回答

审批和提问用可折叠卡片随对话正文滚动，保留底部输入框和未发送的草稿。审批按引擎支持的范围列出选项，不预选授权。用户选择后再确认，权限范围变化时重新选择。文件差异只展示与此次请求匹配的原生工具记录。

在普通桌面会话中，Codex 的 MCP 工具授权按原请求列出仅本次、本会话、始终允许和取消，只有明确提供的范围才可提交。其他 MCP 表单和登录仍交给原生终端。命令审批保留原生选项顺序和完整的命令前缀参数。

Claude Code 按会话、轮次、工具和输入核对 MCP 调用，无法唯一匹配时交回终端。除允许一次和拒绝外，只有原生钩子明确建议给当前工具添加单条允许规则时，才按建议提供本会话或项目本地授权。受管 Worker 不增加持久授权。

完整规则可在审批卡内展开。确认按钮与回执使用简短的决定名称。同一轮的多条审批回执合并显示数量和最近一次决定，可展开逐条查看。待处理请求保持独立。

多题逐题回答，返回时保留选择和文本，最后一次性提交给原请求。提交时立即将问题卡收为对话中的回答，焦点回到当前窗格的主输入框。保留主输入草稿，长按回车不会连带发送草稿。选项显示名称，自填回答显示原文，多题合并并可展开查看。敏感题只显示隐藏提示，回答记录中不保留敏感值。审批仍显示决定回执，回答不在轮次末尾追加数量提示。

提交中与已回答分开显示。命令成功且原请求移除后才标为已回答。拒绝提交时恢复原来的题目和草稿。送达状态未知时禁用重复提交，收起卡片仍显示核实提示。临时记录仅保留在当前视图，切换原生会话时清空。

Codex 异步提问期间继续显示运行状态。允许当前输出完成，保留原生工具调用。原生回答可能晚于接收确认，按原问题标识逐项替换临时内容，同文回答、分批回传和跨轮回传都不会重复显示或互相覆盖。

## Codex 输入预测

在「设置 → 通用」中开启「Codex 输入预测」后，当前可见的 Codex 对话在成功结束一轮且没有草稿、排队消息或待处理请求时，可调用一次 `thread/sample` 生成下一条消息。默认关闭。采样会额外请求当前模型，第三方调用可能消耗额度。旧版协议不支持时跳过，不发起普通回合。

灰字仅供预览，不写入草稿或历史。Tab 将建议填入输入框供编辑，Enter 仍需用户主动发送。Esc、开始输入、切换会话或下一轮开始时丢弃建议。主进程按终端、会话、回合和控制权版本核对归属。拿到采样请求标识后可用 `thread/sample/cancel` 尝试停止生成。

受管 Codex 以原生连接确认的当前线程为准。输入预测和子线程可能沿用同一终端的钩子，只有当前线程的事件能更新会话名称、预览、回合和运行状态。通过 `/new` 或 `/resume` 切换线程后，旧线程迟到的事件也会被忽略。
