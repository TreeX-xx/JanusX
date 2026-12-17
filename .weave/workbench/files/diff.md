---
id: workbench-files-diff
role: decision
state: confirmed
inputs:
  - src/renderer/src/components/viewers/MonacoViewer.tsx
---
# 差异视图行号

Monaco 差异视图按原文件和修改文件各自的行号显示。并排与行内模式都要检查增加、删除和长行对齐，避免普通编辑器设置覆盖差异配置。
