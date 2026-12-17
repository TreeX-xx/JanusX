---
id: workbench-conversation-native-chat
state: confirmed
inputs:
  - src/shared/conversation-capabilities.ts
  - src/main/terminal/conversations.ts
  - tests/unit/codex-conversation.test.ts
---
# 终端和对话共用原生会话

切换视图时保留原生会话，模型调用仍由原引擎承载。按引擎支持情况提供输入、取消、审批、历史和命令。

## 控制链路
<!-- weave: architecture id=control -->

把视图操作路由到已绑定终端和原生会话，执行前重新核对身份。控制链路失去归属时保留原终端入口，并标出暂不可用的动作。待答问题与草稿归属于原会话，切换窗格后不能代答其他请求。
