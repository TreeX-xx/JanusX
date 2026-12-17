---
id: blueprint-documents-legacy-reader
role: decision
state: confirmed
inputs:
  - src/main/harness/service.ts
  - src/main/llm/chat-orchestrator.ts
  - tests/unit/harness-bundle-load.test.ts
---
# 原 Note 的身份和共享读取

原蓝图使用 harness-note/2。共享引擎提供格式解析、索引、事务和监听，桌面适配工作区和并发读取。原 Note 的身份由仓库和 UUID 共同确定，路径变化不会改写历史回执。脉络的数据契约见[主题与资料](topics.md)。
