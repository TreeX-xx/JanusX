---
id: sessions-threads-threads
role: decision
state: confirmed
inputs:
  - src/renderer/src/components/janus/janusChatConversations.ts
  - src/main/llm/chat-orchestrator.ts
---
# 项目对话与旧版线程

项目对话按所属仓库与视图身份绑定。从不同入口打开同一对象时复用持久化对话。历史 Task 线程可以列举和按需读取，蓝图 Plus 的知识浏览无需先建立对话。
