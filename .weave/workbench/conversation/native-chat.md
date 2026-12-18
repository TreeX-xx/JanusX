---
id: workbench-conversation-native-chat
state: confirmed
inputs:
  - src/renderer/src/components/AgentSessionPane.tsx
  - src/renderer/src/components/ConversationRequest.tsx
  - src/renderer/src/components/ConversationQuestions.tsx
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

多题逐题回答，返回时保留选择和文本，最后一次性提交给原请求。只有提交成功且原请求已从待处理列表移除，才在当前视图显示简短回执。回执不记录回答正文，切换原生会话时清空。送达状态未知时禁用重复提交，收起卡片仍显示核实提示。
