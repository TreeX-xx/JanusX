---
id: workbench-files-diff
role: decision
state: confirmed
inputs:
  - src/renderer/src/components/viewers/EditorSurface.tsx
  - src/renderer/src/lib/editor/diff.ts
  - src/renderer/src/lib/editor/history.ts
  - src/renderer/src/lib/editor/runtime.ts
  - src/renderer/src/components/StandaloneFileEditor.tsx
  - src/renderer/src/stores/editor.ts
  - tests/e2e/editor-preview.spec.ts
---
# 差异视图行号

Git HEAD 对比和磁盘冲突复用 CodeMirror 的合并与并排视图。原文只读，当前文档保留编辑和撤销能力。行内模式按原文件编号显示删除行，其余行使用当前文件编号。并排模式两侧分别编号。窄面板默认合并，用户手动选择的布局优先。

Windows 上以盘符、目录边界和大小写判断文件是否属于工作树，向 Git 传入保留原文件名大小写、使用正斜杠的相对路径。HEAD 和草稿都将 UTF-8 BOM 与正文分开，避免把签名标成首行差异。

比较时暂时展开源码里的手动折叠，单独收起大段未变更内容。对比中继续编辑时，原折叠范围跟随修改移动。返回源码时，保留其他折叠，展开光标所在范围。

删除文件尾部且原文没有末尾换行时，保留未变的上下文行。大段删除先显示首尾部分，按需分批展开并重测行号，避免成千上万个删除行同时进入 DOM。
