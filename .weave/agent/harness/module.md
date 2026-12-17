---
id: agent-harness
role: module
state: confirmed
inputs:
  - src/main/harness/execution-adapter.ts
---
# 既有 Task 契约与回执

在桌面查看已有 Task 的范围、验收引用、运行状态、交接和回执，保留已退役桌面执行器的兼容边界。

## 历史运行的读法
<!-- weave: architecture id=structure -->

用 Task URI 查阅契约和可携带回执，按运行身份补充本机线程。历史阅读不触发执行，界面状态不会补签回执。脉络的日常工程维护无需创建 Task 文件。
