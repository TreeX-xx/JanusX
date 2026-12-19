---
id: workbench-files-windows
role: decision
state: confirmed
inputs:
  - src/renderer/src/lib/monaco-runtime.ts
  - src/renderer/src/components/chat/ChatContent.tsx
  - src/renderer/src/components/chat/InteractiveHtml.tsx
  - src/renderer/src/components/chat/InlinePreview.tsx
  - src/main/preview/html-preview-server.ts
  - tests/e2e/conversation-inline-previews.spec.ts
  - tests/e2e/workbench-performance.spec.ts
  - tests/e2e/conversation-file-citations.spec.ts
  - tests/e2e/unified-file-window.spec.ts
  - src/renderer/src/components/viewers/VideoViewer.tsx
---
# 文件预览、编辑和外部刷新

内嵌预览属于全局工具区，独立浮窗由 Electron 承载。文件会话按工作树和文件身份管理。复制或在系统中定位时取当前标签路径，宿主校验调用来源与文件。

助手回复中的可视化标记和独立本地 HTML 链接在进入可视范围时加载交互页面。用户可以直接操作，在右侧展开或移回对话时复用同一个页面，保留输入与脚本状态。原文件仍可单独在内置浏览器打开。HTML 代码块先显示静态预览，选择“运行交互”后才启用脚本，支持切回源码。Markdown 和 PDF 保留点击卡片后在右侧打开的行为。

消息中的交互页面使用独立沙箱，限制外部导航、网络请求和宿主访问。文件须位于对应工作树内，宿主核验路径后将资源限制在文档目录内，单个文件至多 5 MiB。预览不可用时保留重试和原文件入口。

## 外部修改
<!-- weave: architecture id=refresh -->

未编辑的文档可刷新磁盘内容。有未保存修改时保留草稿并提示冲突。重新加载、另存和关闭都要针对原文件，避免工作区切换后写错位置。
