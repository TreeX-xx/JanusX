---
id: blueprint-review-suggestions
role: module
state: confirmed
dependsOn:
  - blueprint-review
inputs:
  - plugins/blueprint/src/main/blueprint/suggestions/service.ts
  - plugins/blueprint/src/main/blueprint/suggestions/sources.ts
  - tests/unit/blueprint-suggestions.test.ts
---
# 审核建议有效期

管理每篇 Note 当前的审核报告和建议，负责发布、处理、失效与清理。

## 结果更新与失效
<!-- weave: architecture id=structure -->

报告绑定工作树、分支、文档身份和输入版本。改名保留身份，内容变化需复核，文件暂时不可读时保留报告。确认目标已删除后清理。定向修复会使旧集合退出当前结果，复审通过后整批替换。
