---
id: workbench-files-windows
role: decision
state: confirmed
inputs:
  - src/renderer/src/lib/monaco-runtime.ts
  - src/renderer/src/components/chat/ChatContent.tsx
  - src/renderer/src/components/chat/InteractiveHtml.tsx
  - src/renderer/src/components/chat/interactive-html-page.ts
  - src/renderer/src/components/chat/InteractiveHtml.module.css
  - src/renderer/src/components/chat/InlinePreview.tsx
  - src/main/preview/html-preview-server.ts
  - tests/e2e/conversation-inline-previews.spec.ts
  - tests/e2e/conversation-html.spec.ts
  - tests/e2e/workbench-performance.spec.ts
  - tests/e2e/conversation-file-citations.spec.ts
  - tests/e2e/unified-file-window.spec.ts
  - src/renderer/src/components/viewers/VideoViewer.tsx
---
# 文件预览、编辑和外部刷新

内嵌预览属于全局工具区，独立浮窗由 Electron 承载。文件会话按工作树和文件身份管理。复制或在系统中定位时取当前标签路径，宿主校验调用来源与文件。

## 对话中的 HTML 交互
<!-- weave: decision id=conversation-html -->

助手回复中的可视化标记和独立本地 HTML 链接进入可视范围时才加载。正文和源码引用保留链接文字，点击后在右侧 HTML 面板打开。流式输出补上标点、换行或后文时，已展开的页面仍可回到对话中操作。正文链接收回的页面放在段落末尾。

同一工作树、同一文件的引用共用一个运行中的页面。展开、收回和切换引用时保留输入与脚本状态。从悬浮 Janus 对话展开时收起遮挡，返回时恢复对话。不同工作树独立。最后一处引用与右侧面板都关闭后释放页面资源。

卡片和面板的“更多 HTML 操作”提供“在内置浏览器打开”和“编辑预览”。浏览器单独加载原文件。对话预览失败时提示重试，由用户决定是否打开浏览器。文件树双击 HTML 仍在内置浏览器打开，外部网址保留原有打开方式。

HTML 代码块先显示静态预览，选择“运行交互”后才启用脚本，支持切回源码。Markdown 和 PDF 保留点击卡片后在右侧打开的行为。

消息中的交互页面使用独立沙箱，限制外部导航、网络请求和宿主访问。文件须位于对应工作树内，宿主核验路径后将资源限制在文档目录内，单个文件至多 5 MiB。预览不可用时保留重试和原文件入口。

## 外部修改
<!-- weave: architecture id=refresh -->

未编辑的文档可刷新磁盘内容。有未保存修改时保留草稿并提示冲突。重新加载、另存和关闭都要针对原文件，避免工作区切换后写错位置。
