---
id: agent-html-preview
role: requirement
state: draft
sources:
  - path: .weave/blueprint/documents/assets/requirements-373a503e.md
    at: 会话中的 HTML 产物预览 · 旧版勾选 0/4
    sha256: 67e07e25c4014c1eb30cfe7b739adf663c84a4059da9641ad902bb9187339e34
inputs:
  - src/main/preview/html-preview-server.ts
  - src/renderer/src/components/viewers/HtmlPreviewFrame.tsx
  - tests/e2e/html-preview-diagnostics.spec.ts
checks:
  ac-1:
    expect: Any engine writing `*.html` auto-opens the right-side preview within 1s of `tool-end`.
  ac-2:
    expect: Overwriting an open artifact refreshes it。manual close suppresses further auto-opens within the task.
  ac-3:
    expect: Janus streams incremental rendering and settles to a file-level artifact with open-in-editor, open-in-browser, and copy-path actions.
  ac-4:
    expect: The 2MB delta and 5MB file caps trigger truncation plus notice.
---
# 会话中的 HTML 产物预览

用户应能从对话直接查看生成的 HTML，预览范围随文件和工作区授权。页面加载失败时保留文件入口与会话内容。
