---
id: workbench-files
role: module
state: confirmed
dependsOn:
  - workspace
inputs:
  - src/renderer/src/components/FileEditor.tsx
  - src/renderer/src/components/StandaloneFileEditor.tsx
---
# 文件编辑与预览

统一文件树、终端路径和对话引用的打开方式。

## 打开与保存
<!-- weave: architecture id=structure -->

文件树、终端路径和对话引用复用查看器。路由按工作树、文件和窗口位置复用实例。外部变化可刷新只读预览，若有未保存编辑则保留草稿并提示冲突。
