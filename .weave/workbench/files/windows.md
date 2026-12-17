---
id: workbench-files-windows
role: decision
state: confirmed
inputs:
  - src/renderer/src/lib/monaco-runtime.ts
  - src/renderer/src/components/viewers/VideoViewer.tsx
---
# 文件预览、编辑和外部刷新

内嵌预览属于全局工具区，独立浮窗由 Electron 承载。文件会话按工作树和文件身份管理。复制或在系统中定位时取当前标签路径，宿主校验调用来源与文件。

## 外部修改
<!-- weave: architecture id=refresh -->

未编辑的文档可刷新磁盘内容。有未保存修改时保留草稿并提示冲突。重新加载、另存和关闭都要针对原文件，避免工作区切换后写错位置。
