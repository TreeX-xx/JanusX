---
id: workbench-files-markdown
role: decision
state: confirmed
inputs:
  - src/renderer/src/components/viewers/local-asset.tsx
  - src/renderer/src/components/MarkdownPane.tsx
  - tests/e2e/markdown-preview-html.spec.ts
---
# Markdown 文稿与资源解析

Markdown 独立工具按文稿维护编辑内容和预览。用源文档目录解析图片与相对链接，交由工作区文件能力读取，校验边界。预览中的强调和行内代码分别使用语义配色。不要依赖临时草稿跨重启保存。
