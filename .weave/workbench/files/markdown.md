---
id: workbench-files-markdown
role: decision
state: confirmed
inputs:
  - src/renderer/src/components/viewers/MarkdownViewer.tsx
  - src/renderer/src/stores/editor.ts
  - src/renderer/src/components/viewers/local-asset.tsx
  - src/renderer/src/components/MarkdownPane.tsx
  - tests/e2e/markdown-preview-html.spec.ts
---
# Markdown 文稿与资源解析

Markdown 独立工具按文稿维护编辑内容和预览。用源文档目录解析图片与相对链接，交由工作区文件能力读取，校验边界。Markdown 文件预览按工作树与文件保存阅读位置，和代码编辑器的滚动状态分开。切换项目时，离开的文件即使稍后才卸载，也要把位置写回原工作树。不要依赖临时草稿跨重启保存。
