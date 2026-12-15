---
{
  "schema": "harness-note/2",
  "id": "0fc34aee-911c-44f3-b873-a1272d93631a",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-10-08",
  "updated": "2026-12-12T05:27:54.851Z",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/dc1aca7c-408f-406d-add4-ba78d556b662",
  "moduleState": "implemented",
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/harness/task-thread.ts","role":"entry"},
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/components/janus/janusChatConversations.ts",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/components/janus/useJanusChat.ts",
      "role": "implementation"
    }
  ]
}
---

# 项目对话与 Task 线程

## Responsibility

维护 Janus 对话与项目视图的绑定，并提供已有 Task 的本地线程和实施记录。

## Design

项目会话按工作区和 viewRef 激活。切换焦点时沿用原对话，具体选择由[会话控制器](../../../../src/renderer/src/components/janus/janusChatConversations.ts)管理。蓝图插件中的[维护对话](../../blueprint/maintenance/module.md)独立绑定实际工作树。

[线程读取器](../../../../src/main/harness/task-thread.ts)按运行记录查找本地线程。查看历史不会创建新线程。运行结果和可携带回执由[Task 适配器](../../agent/harness/module.md)读取。

## Related documents

[历史线程读取](thread-registry-activation.md)维护当前接口。[项目对话沿革](project-conversation-controller.md)和[早期线程格式](persistent-task-threads.md)仅供解释旧记录。
