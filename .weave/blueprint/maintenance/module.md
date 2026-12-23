---
id: blueprint-maintenance
role: module
state: confirmed
dependsOn:
  - blueprint-documents
inputs:
  - plugins/blueprint/src/ui/Maintenance.tsx
  - plugins/blueprint/src/main/janus/maintenance/service.ts
---
# 旧蓝图讨论与文件修改

提供针对所选工作树的只读讨论、文件修改预览和确认写入。

## 授权写入
<!-- weave: architecture id=structure -->

旧蓝图的维护会话固定项目和工作树，切换页面不会改变待处理请求的目标。提案被替换、来源变化或继续讨论后需重新预览。蓝图 Plus 支持直接编辑，暂未接入内部讨论和审核。
