---
id: agent-streaming
role: decision
state: confirmed
inputs:
  - src/shared/theme/definition.ts
---
# 流式回复与工具进度

按实际到达的顺序呈现模型公开输出、工具活动和后续回答。工具项使用调用身份更新，重连后按同一身份合并。长结果可折叠，失败、取消和仍在运行的状态保持可见。
