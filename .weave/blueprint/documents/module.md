---
id: blueprint-documents
role: module
state: confirmed
dependsOn:
  - workspace
inputs:
  - plugins/blueprint/src/ui/weave/model.ts
---
# 文档、章节与资料

工程知识、原始资料和验收依据共用一个模块目录。文档身份与显示标题分开，原件按版本固定。

## 索引的输入
<!-- weave: architecture id=structure -->

脉络从当前根下的 .weave/ 重建索引，按需读取主题、章节和资料。相对链接从文件所在目录解析。旧蓝图通过共享读取器识别 Note URI 和原文哈希，跨仓链接需要对应的检出上下文。
