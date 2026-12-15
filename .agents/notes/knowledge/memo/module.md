---
{
  "schema": "harness-note/2",
  "id": "8b9914bb-f0f0-4bd2-bd8c-c8bbec7dc487",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-12-12",
  "updated": "2026-12-12T05:29:28.721Z",
  "moduleState": "implemented",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/c1c04881-a2fb-430f-bc26-528027d0e5cf",
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/memo/service.ts","role":"entry"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/renderer/src/stores/memo.ts","role":"implementation"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/memo/chat-tools.ts","role":"implementation"}
  ]
}
---

# 备忘录与里程碑

## Responsibility

管理用户主动编辑的备忘录、星节点、记录和线性里程碑。用户可以选择当前要与 Chat 讨论的内容，个人画像开关不决定备忘录是否可用。

## Design

[备忘录服务](../../../../src/main/memo/)维护文件和局部更新，[渲染端状态](../../../../src/renderer/src/stores/memo.ts)维护选中项和编辑状态。[对话工具](../../../../src/main/memo/chat-tools.ts)使用发送时捕获的目标，写入按修订检查，避免后续选择变化导致改错对象。

[数据和对话约定](user-todo-janus.md)说明手动编辑与工具如何协作。[里程碑设计评审](milestone-design-review.md)讨论产品交互，项目自身的版本规划归[产品规划](../../planning/module.md)。
