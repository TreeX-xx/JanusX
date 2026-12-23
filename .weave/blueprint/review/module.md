---
id: blueprint-review
role: module
state: confirmed
dependsOn:
  - blueprint-documents
inputs:
  - plugins/blueprint/src/main/blueprint/review/git-scheduler.ts
  - plugins/blueprint/src/main/blueprint/review/service.ts
---
# 旧蓝图审核与复核

按工作树、分支及原文版本审核 Note。

## 报告如何生效
<!-- weave: architecture id=structure -->

Git 调度选择审核时机。服务读取工作树中的正文和代码依据，建议管理核对输入版本后发布。模型失败、证据不足和完整审核无发现分开显示。修复后等待复审。
