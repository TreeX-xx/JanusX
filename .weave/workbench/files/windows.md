---
id: workbench-files-windows
role: decision
state: confirmed
inputs:
  - src/renderer/src/components/viewers/EditorSurface.tsx
  - src/renderer/src/lib/editor/runtime.ts
  - src/renderer/src/lib/editor/document.ts
  - src/renderer/src/lib/editor/history.ts
  - src/renderer/src/lib/editor/language.ts
  - src/renderer/src/lib/editor/edit-batch.ts
  - src/main/office/office-preview-controls.ts
  - src/renderer/src/lib/editor-warmup.ts
  - src/renderer/src/lib/terminal-output-links.ts
  - src/renderer/src/stores/editor.ts
  - src/renderer/src/features/workspace/useWorkspaceBootstrap.ts
  - tests/unit/editor-cache.test.ts
  - src/main/lib/editor-save.ts
  - tests/unit/editor-document.test.ts
  - tests/unit/editor-language.test.ts
  - tests/e2e/office-preview-controls.spec.ts
  - tests/e2e/editor-preview.spec.ts
  - src/renderer/src/components/chat/ChatContent.tsx
  - src/renderer/src/components/chat/InteractiveHtml.tsx
  - src/renderer/src/components/chat/interactive-html-page.ts
  - src/renderer/src/components/chat/InteractiveHtml.module.css
  - src/renderer/src/components/chat/InlinePreview.tsx
  - src/main/preview/html-preview-server.ts
  - tests/e2e/conversation-inline-previews.spec.ts
  - tests/e2e/conversation-html.spec.ts
  - tests/unit/html-preview-server.test.ts
  - tests/e2e/workbench-performance.spec.ts
  - tests/e2e/conversation-file-citations.spec.ts
  - tests/e2e/unified-file-window.spec.ts
  - src/renderer/src/components/viewers/VideoViewer.tsx
  - src/shared/video.ts
  - src/renderer/src/lib/file-classification.ts
  - src/main/preview/video.ts
  - src/main/preview/video-conversion.ts
  - src/main/ipc/file-handlers.ts
  - tests/unit/file-classification.test.ts
  - tests/unit/workspace-runtime-files.test.ts
  - tests/unit/video-conversion.test.ts
  - tests/e2e/video-preview-desktop.spec.ts
---
# 文件预览、编辑和外部刷新

内嵌预览属于全局工具区，独立浮窗由 Electron 承载。文件会话按工作树和文件身份管理。复制或在系统中定位时取当前标签路径，宿主校验调用来源与文件。

## 对话中的 HTML 交互
<!-- weave: decision id=conversation-html -->

助手回复中的可视化标记和独立本地 HTML 链接进入可视范围时才加载。正文和源码引用保留链接文字，点击后在右侧 HTML 面板打开。流式输出补上标点、换行或后文时，已展开的页面仍可回到对话中操作。正文链接收回的页面放在段落末尾。

同一工作树、同一文件的引用共用一个运行中的页面。展开、收回和切换引用时保留输入与脚本状态。从悬浮 Janus 对话展开时收起遮挡，返回时恢复对话。不同工作树独立。最后一处引用与右侧面板都关闭后释放页面资源。

卡片和面板的“更多 HTML 操作”提供“在内置浏览器打开”和“编辑预览”。浏览器单独加载原文件。对话预览失败时提示重试，由用户决定是否打开浏览器。文件树双击 HTML 仍在内置浏览器打开，外部网址保留原有打开方式。

HTML 代码块先显示静态预览，选择“运行交互”后才启用脚本，支持切回源码。Markdown 和 PDF 保留点击卡片后在右侧打开的行为。

消息中的交互页面使用独立沙箱，限制外部导航、网络请求和宿主访问。文件须位于对应工作树内，宿主核验路径后将资源限制在文档目录内，单个文件至多 5 MiB。预览框可以跳转到同目录下的 HTML 页面，宿主核对请求路径和实际文件位置。普通资源请求不能读取其他 HTML 文件。

点击对话链接时打开原文件并保留链接锚点。同一文件切换锚点时保留输入，单纯展开和收回则保留当前子页面。目标不存在、超出预览范围或文件过大时，面板和对话都显示原因，保留原文件入口。重试或再次点击对话链接时重新加载入口页面。

## 视频预览
<!-- weave: decision id=video -->

文件树、终端路径和会话引用中的 WebM、MP4、M4V、MOV、MKV 和 AVI 复用只读播放器。内嵌面板和独立浮窗之间切换时保留进度。本地文件按需分段读取。远程文件上限为 32 MiB，同一次预览中跳转和转换复用已下载的内容。

优先由桌面播放器直接播放。解码失败或只能读取音轨时，调用用户电脑上的 FFmpeg 生成临时 H.264 MP4 预览，保留第一条可用音轨并转为 AAC。安装包不附带 FFmpeg。未找到时提示安装、加入 PATH 并重试。预览仅使用当前窗口已打开的视频，原文件保持不变。转换限时 10 分钟，临时文件达到 1 GiB 时停止提供预览。关闭预览或退出应用会取消正在进行的转换并清理临时文件。

## 编辑器加载和文档会话

工作台、浮窗和运行配置的高级 JSON 编辑共享 CodeMirror 6。默认在空闲时预加载文件窗口，在终端或回复的代码链接上悬停时预加载编辑组件。预热不读取文件，省内存模式跳过预热。内容先到时，加载占位最多显示前 4096 个字符。

终端只解析鼠标指向的逻辑行。Windows 盘符路径、相对路径及行列后缀按该终端的工作目录和工作树解析。远端路径留在对应工作区。已有选区或终端程序接管鼠标时避免误开。

每个打开的标签保留独立的文本、选区、折叠和撤销历史，切换时释放视图和监听器。跨窗口先传草稿和光标。普通换行的小文档可额外传递撤销和折叠状态，每个文档最多传 262144 个字符，整组可选状态连同未编辑副本最多传 1048576 个字符。混合换行只在当前窗口保留撤销历史。关闭后重新打开从干净状态开始。

混合换行按原文逐行保留分隔符，成组撤销时还原整组修改前的换行。清空单独 CR 与单独 LF 之间的文字时，写出 CR 和 CRLF 两个分隔符，避免重新打开后丢掉空行。

语言按需加载，脚本只标记语法错误。大 JSON 在后台线程诊断。单行超过 65536 个字符时，暂停自动换行和同步解析，JSON 由后台线程补充可见区域高亮。编辑后恢复普通行长时自动恢复语法功能。

压缩 JSON 可能在同一行产生数万处排版修改。逐处替换会反复复制余下的长行。格式化与全部替换合并密集修改，保留选区位置、混合换行和单次撤销。超过 131072 个字符的 JSON 由后台线程准备格式化结果，用户继续输入、改变选区或关闭视图时取消旧任务。

Office 幻灯片切换查看模式时保留当前页。连续模式的按钮翻页直接定位目标，避免仍在进行的平滑滚动把页码改回原值。

## 外部修改
<!-- weave: architecture id=refresh -->

未编辑的文档可刷新磁盘内容。有未保存修改时保留草稿并提示冲突。重新加载、另存和关闭都要针对原文件，避免工作区切换后写错位置。

文件窗口统一处理已打开文档的变更通知。工作区的文件树和 Git 刷新不再重复读取编辑器内容。单文件通知仅失效对应路径的缓存。同一标签仍在读取时，把连续通知合并为一次后续读取，切换工作树后按原标签身份更新。批量通知涵盖未保存的草稿时，先核对磁盘版本，避免无关写入触发提示。

2026-12-22 的迁移前对测复现了本地草稿覆盖外部修改。现由读取、缓存、刷新和保存共同维护原始 UTF-8 字节的版本，BOM 与换行符单独保留。宿主串行校验版本，发现冲突时保留草稿并展示磁盘对比。用户确认覆盖后仍要重新校验。外部程序不受宿主队列约束，校验与原子替换间仍有竞争窗口。

在 Windows 临时工作区实测外部刷新和文件占用。短暂占用时重新核对版本并有限重试，持续占用时显示错误、保留原文件和草稿，解锁后可以再次保存。复现步骤和测量口径见[编辑器迁移对测](../../../scripts/performance/editor-prototype/README.md)。
