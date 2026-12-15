---
{
  "schema": "harness-note/2",
  "id": "52c58019-061e-429e-9140-3af2428ce5d4",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-12-12",
  "updated": "2026-12-12T05:29:28.721Z",
  "moduleState": "implemented",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/95ec5f71-33e3-4f71-aa05-d3e725c33b10",
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/harness/execution-adapter.ts","role":"entry"}
  ]
}
---

# Task 契约与运行记录

## Responsibility

在桌面查看已有 Task 的范围、验收引用、运行状态、交接和回执，保留已退役桌面执行器的兼容边界。

## Design

[执行适配器](../../../../src/main/harness/execution-adapter.ts)按 Task URI 读取可携带的结果，按运行身份补充本机状态。[线程记录](../../sessions/threads/module.md)提供本地对话和实施历史。查看历史不启动任务，界面展示和文档勾选也不能补签执行证据。

[契约采纳](task-contract-adoption.md)说明已有材料如何形成明确范围。[版本接入记录](../../blueprint/workflowx-v2-adoption.md)说明旧回执与当前 Note 格式的关系。可选 Worker 派工归 [SuperAgent](../superagent/module.md)。
