---
id: agent-runtime
role: decision
state: confirmed
inputs:
  - src/shared/ipc/llm.ts
---
# 对话执行与宿主权限

共享引擎负责回合循环、模型调用和事件顺序。JanusX 提供工作区、工具执行和用户审批端口。模型只能提出工具调用，真正执行前由宿主校验当前目录和授权。发生取消时停止本轮并结束对应事件流。
