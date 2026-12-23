---
id: blueprint-navigation-reading
state: confirmed
inputs:
  - plugins/blueprint/src/ui/BlueprintAttention.tsx
  - plugins/blueprint/src/ui/NoteReviewPanel.tsx
  - tests/unit/blueprint-note-reading.test.ts
---
# 阅读版本与建议定位

按文档身份和读取到的摘要标记已读。新版本到达后旧阅读状态不能覆盖未读标记。建议打开目标文档和对应段落，来源有变化时先提示复核。
