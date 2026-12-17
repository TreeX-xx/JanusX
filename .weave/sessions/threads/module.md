---
id: sessions-threads
role: module
state: confirmed
dependsOn:
  - sessions
inputs:
  - src/main/harness/task-thread.ts
  - src/renderer/src/components/janus/janusChatConversations.ts
---
# 项目对话与历史线程

维护 Janus 对话与项目视图的绑定，并提供已有 Task 的本地线程和实施记录。

## 会话绑定
<!-- weave: architecture id=structure -->

按工作区与 viewRef 激活项目会话，切换焦点沿用原对话。原蓝图维护会话独立绑定实际工作树。历史线程按运行记录查找，查看不会创建线程。
