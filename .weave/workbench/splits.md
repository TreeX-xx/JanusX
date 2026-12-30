---
id: workbench-splits
role: decision
state: confirmed
inputs:
  - src/renderer/src/extensions/builtins.tsx
  - src/renderer/src/components/GlobalToolsLayout.tsx
  - src/renderer/src/components/GlobalToolsLayout.module.css
  - src/renderer/src/lib/tools-motion.ts
  - src/renderer/src/components/right-tools/AuxiliaryPanelButtons.tsx
  - src/renderer/src/extensions/plugin-runtime.tsx
  - src/renderer/src/components/AgentSessionPane.tsx
  - src/renderer/src/components/Sidebar.tsx
  - src/renderer/src/components/Sidebar.module.css
  - src/renderer/src/components/TerminalArea.tsx
  - src/renderer/src/components/TerminalArea.module.css
  - src/renderer/src/lib/pane-drop-hint.ts
  - src/renderer/src/lib/pane-drop-preview.ts
  - src/renderer/src/lib/pane-tab-drag.ts
  - tests/unit/pane-drop-hint.test.ts
  - tests/e2e/pane-tab-drag.spec.ts
  - tests/e2e/split-pane-heading.spec.ts
  - src/renderer/src/styles/globals.css
  - src/renderer/src/lib/divider-highlight.ts
  - src/renderer/src/hooks/useDividerDrag.ts
  - src/renderer/src/components/PaneDivider.tsx
  - src/renderer/src/components/SuperAgentPanes.tsx
  - src/renderer/src/components/janus/SuperAgentParallel.tsx
  - src/renderer/src/components/ConversationClips.tsx
  - src/renderer/src/components/right-tools/RightDock.tsx
  - src/renderer/src/components/viewers/ViewerDivider.tsx
  - tests/e2e/resize-dividers.spec.ts
  - tests/e2e/global-tools.spec.ts
  - tests/e2e/blueprint-local.spec.ts
---
# 项目和全局工具的独立分屏

外层分隔主工作区与工具区。普通会话和 SuperAgent 共用外层分栏宽度，各自保留工具标签、选中项、内部分屏比例和收起状态。项目区仍按项目恢复分屏树。[SuperAgent 与普通会话分屏](session-tools.md)时，整个项目窗格树和常驻的 SuperAgent 共用一条可调整的分隔线，退出时不合并原项目的窗格。切换会话或主动聚焦其他会话窗格时同步恢复对应工具区。首次进入的会话默认没有打开的工具。空项目已有的工具随首个新会话保留。切换只改变显示，草稿、文件和浏览器资源仍由各工具按原归属维护。标签只能在来源区域内排序、靠边分屏或合并。移动工具时复用实例，避免运行状态丢失。

从侧栏拖入会话、拖动窗格标题或标签时，共用同一套落点预览。以原窗格边界判断方向，靠边时原内容让位，标签条用于排序。将项目窗格标题拖到另一格中央，显示双向箭头，松手交换整个窗格，保留各自的标签组。快速分屏下从侧栏拖入已有会话也可这样交换。普通布局从侧栏拖入或拖动单个标签到中央仍然合并。拖动只预览，松手才写入分屏树。取消后恢复原布局。跟随最新消息的会话在让位时保持跟随，已在阅读旧消息的会话不强制滚到底部。预览期间保持终端行列数，避免反复调整 PTY。

手动分屏的项目窗格高度小于 460 像素时使用紧凑输入栏，聚焦后展开操作。增高窗格可恢复完整输入栏并保留草稿。

深色主题使用石墨灰底、低对比度点阵和短边线提示方向，浅色主题跟随工作台底色。落点切换用 110 毫秒，原窗格让位用 135 毫秒，新窗格落位用 240 毫秒。边界保留最多 8 像素容差，减少动态效果或开启轻量模式时跳过动画。

可拖动分隔条使用 `data-resize-axis` 标明指针移动方向，左右为 x，上下为 y。普通分栏静止时显示 1 像素淡线，快速分屏、用量抽屉、固定工具面板和会话片段栏沿用已有边界。底线在交互期间保持原宽和亮度。悬停时，主题色在指针附近沿分隔条向两端渐隐，拖动时局部加深。松手后指针仍在条内则回到悬停亮度，移出后淡去。键盘聚焦时在中点提示。仅透明度做过渡，移入和按下用 140 毫秒，移出用 220 毫秒，减少动态效果或轻量模式下关闭过渡。并行会话拖动时暂停网格过渡。Markdown 和 HTML 预览保留 3 像素布局宽度，将命中区扩到 9 像素，用指针捕获跨过预览内容，比例限制为 20% 至 80%。

普通窗格、快速分屏、SuperAgent 与会话分屏、并行分析网格、项目与工具区、预览、固定工具面板、用量抽屉和会话片段栏共用 `useDividerDrag`。按下时记录当前尺寸，按指针位移调整，保留每个位置的尺寸限制和键盘操作。窗口跟踪移动，指针移出分隔线或捕获失败时仍可拖动。拖动期间阻止选中文字，每帧合并更新，松手采用最终位置。macOS 上多个鼠标键同时处于按下状态时，左键可能只触发 `mousedown`，移动事件的 `buttons` 也可能提前丢失左键标志。这条路径以左键 `mouseup` 结束。窗口失焦、方向切换、指针取消或组件卸载时清理拖动状态。

项目区和工具区之间的分隔条保留 9 像素间距和 1 像素细线，鼠标可在 14 像素宽的区域起拖。分隔条隐藏时一并移除扩展的拖拽区域，避免在底部用量面板中聚焦控件时项目和底栏横移。

拖动项目区和工具区之间的分隔条时，蓝图 Plus 等原生视图保持挂载，随窗格更新位置和尺寸。仅改变宽度或分屏比例时不触发遮挡。区域展开或收起的过渡动画仍临时遮挡工作区原生视图，避免盖住相邻内容。

手动收起右侧工具区时，先让宿主显示蓝图等原生视图的最后一帧，再隐藏原生视图。重新展开时，同一视图直接复用这帧画面，等分栏到位后再交给原生视图。更换项目、工作树、文档或插件实例时清除旧画面。取帧失败、超时或没有可复用的画面时直接切换，避免空白面板滑动。减少动态效果时跳过取帧和动画。

收起和展开时，工具区按展开宽度排版，沿边界裁切，避免标签和正文反复换行。快速反向切换时以实际动画结束时间为准。左侧正在内嵌新建会话时，标题栏重新展开右侧工具区应保留表单和分栏比例。
