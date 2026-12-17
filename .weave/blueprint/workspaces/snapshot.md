---
id: blueprint-workspaces-snapshot
role: decision
state: confirmed
inputs:
  - packages/note-tools/src/authoring.ts
  - plugins/blueprint/src/ui/graph/module-browsing.ts
  - tests/unit/workflowx-v2.test.ts
---
# 旧蓝图的跨仓快照

从指定检出读取带身份和内容哈希的来源。跨仓快照只应用于明确选择的目标，按文档身份核对差异。引用保持原仓库身份，来源不可用时保留诊断，防止误用同路径的其他版本。
