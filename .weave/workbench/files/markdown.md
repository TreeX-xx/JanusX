---
id: workbench-files-markdown
role: decision
state: confirmed
inputs:
  - src/renderer/src/components/note/DraftReader.tsx
  - src/renderer/src/components/note/DraftSelection.tsx
  - tests/e2e/island-harness/global-tools.tsx
  - src/renderer/src/components/MarkdownPane.module.css
  - src/renderer/src/components/note/QuickNote.tsx
  - src/renderer/src/components/note/QuickNote.module.css
  - tests/e2e/global-tools.spec.ts
  - src/renderer/src/components/viewers/MarkdownViewer.tsx
  - src/renderer/src/stores/editor.ts
  - src/renderer/src/components/viewers/local-asset.tsx
  - src/renderer/src/components/MarkdownPane.tsx
  - tests/e2e/markdown-preview-html.spec.ts
---
# Markdown 文稿与资源解析

Markdown 独立工具按文稿维护编辑内容和预览。用源文档目录解析图片与相对链接，交由工作区文件能力读取，校验边界。Markdown 文件预览按工作树与文件保存阅读位置，和代码编辑器的滚动状态分开。切换项目时，离开的文件即使稍后才卸载，也要把位置写回原工作树。不要依赖临时草稿跨重启保存。

独立工具让正文占满文稿列表原先常驻的空间。归属、文稿切换和视图切换放在标题栏。打开已有内容默认阅读，新建空稿直接编辑。分栏随面板宽度在左右和上下排列间切换。

原位编辑只替换解析器标定的顶层 Markdown 块，避免相同段落或行内格式造成误改。选文浮层将标题、选段和可选的润色或总结指令追加到当前 AI 对话草稿，终端模式使用括号粘贴，均由用户确认发送。项目文稿限本项目会话，全局文稿可引用到当前项目。没有合适会话时提供复制操作。
