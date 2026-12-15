---
{
  "schema": "harness-note/2",
  "id": "7dc80fca-946c-43a9-af33-9678cb667737",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-12-12",
  "updated": "2026-12-12T13:57:48.258Z",
  "moduleState": "implemented",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/19cd1394-b2cb-4819-8fde-5f12de16574c",
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/renderer/src/components/FileEditor.tsx","role":"entry"},
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/components/StandaloneFileEditor.tsx",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/components/FileViewerContent.tsx",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/office/office-preview-proxy.ts",
      "role": "implementation"
    }
  ]
}
---

# 文件编辑、预览与差异

## Responsibility

统一文件树、终端路径和对话引用的打开方式。按工作树管理文件标签、草稿、保存冲突和独立窗口。

## Design

[文件编辑器](../../../../src/renderer/src/components/FileEditor.tsx)和[独立窗口](../../../../src/renderer/src/components/StandaloneFileEditor.tsx)共享[查看器](../../../../src/renderer/src/components/FileViewerContent.tsx)。[窗口路由](unified-file-window.md)决定复用已有浮窗还是在工具区打开，外部改动需区分只读刷新与未保存编辑。

Markdown 的本地资源按[源文件路径](markdown-preview-local-assets.md)解析。WebM 使用[只读播放器](file-editor-experience.md)，内嵌面板与浮窗之间可接续播放进度。Office 预览经[宿主代理](../../../../src/main/office/office-preview-proxy.ts)访问，打包依赖见 [OfficeCLI](officecli-bundled.md)。比较视图和终端回合差异只用于阅读改动。
