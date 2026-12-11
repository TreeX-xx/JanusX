---
{
  "schema": "harness-note/2",
  "id": "19cd1394-b2cb-4819-8fde-5f12de16574c",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-09-26",
  "class": "architecture",
  "tags": ["product","surface"],
  "relations": [
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/41a64d3c-2811-4dc8-a1ab-2c5c541ec123"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/93151b7b-6a33-5e5d-bf83-f2109fc85389"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/b1978fa7-4732-553a-83c3-12aefd34c248"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/671574ba-c6e4-54ab-8fee-8d762e72f622"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/48db2e15-9318-5068-b300-b1913abf5463"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/b32f92b5-0256-5402-8a15-d19e9fa4db73"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/5c873080-4f76-597f-9fbd-0bdcc59a02a3"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/8688b5ab-1f7f-5ff9-ba1b-ef75b7fd5917"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/c0b4743b-71be-462a-97da-27e40bc5d67a"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/a162efb4-23a7-4468-95e6-7163fe7efdc0"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/7b4800da-0ea0-4f63-9f15-7ce60e721bd7"}
  ],
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/b2e7f160-2d77-4cc4-8828-b9cf3e5d931a",
  "codeRefs": [
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/components/right-tools/RightDock.tsx",
      "symbol": "RightDock",
      "role": "entry"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/components/FileEditor.tsx",
      "symbol": "FileEditor",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/components/janus/JanusIsland.tsx",
      "symbol": "JanusIsland",
      "role": "implementation"
    }
  ],
  "updated": "2026-12-11T08:10:23.645Z",
  "moduleState": "partial"
}
---

# 工作台与产物界面

## Responsibility

工作台组织 pane、Island、侧边工具、对话和文件编辑窗口。`RightDock` 承载侧栏工具，`FileEditor` 与共享查看器负责文件阅读和编辑，`JanusIsland` 提供对话、动作和通知入口。会话持久化、Agent 执行和 Note 事务分别由所属模块管理。

主侧栏提供新建会话、历史、工具箱、项目树与设置入口。用户可在「设置 → 外观 → 侧栏常驻工具」选择工具箱条目并调整顺序，常用工具显示在工具箱下方。项目树用暖灰底色标出正在分屏显示的终端，包括其他工作区的终端。历史在主区提供搜索、归档和恢复。设置在主区展开，从设置返回时保留原有终端、草稿和编辑器。嵌入式分类、用量布局与控件尺寸见[设置布局](settings-layout.md)，分支选择和收起导航见[终端侧栏](../terminal/terminal-sidebar-states.md)。历史页的标题栏留白，打开终端后显示会话名称。Island 位于标题栏右上角控件组的最左侧，鼠标靠近或键盘聚焦时从静默态唤醒。内嵌设置中也可打开快捷提问和完整对话。详见 [Janus 角色与对话面板](island-hifi-optimized-alignment.md)。

当前工作区尚无会话时，侧栏「新建会话」和快捷键聚焦终端区内的表单，点阵也限于该区域。已有会话时，同一入口在终端区左上角打开紧凑面板。用户选择工作区、分支、引擎及适用的启动视图后再启动，打开的工具仍可操作。[新建会话的呈现位置](requirements/session-launcher-placement.md)

「设置 → 外观 → Janus 形象」可切换四款官方造型，也可用一张 PNG 或 WebP 创建完整角色。选择会同步到顶栏、桌宠和圆桌主持人，重启后恢复。[Janus 桌宠与换装](ideas/janus-functional-character.md)记录四套形象的点击反馈、真实待办跳转、桌面大小和位置恢复。

[运行配置](run-config-island-cards.md)在主区编辑当前项目或工作树，支持差异审阅、助手对话、写入审批、测试和启动。

「工具箱 → 设计」在本地会话中提供设计主页、React、Vue 组件与 HTML 文件导入、项目路由预览和工作树内的空白画布。同一工作树的同一组件共享预览服务，近期会话各自保留交互状态。组件预览可以在「交互」试用与「设计」点选间切换，回到主页后可从「最近预览」重开本会话看过的组件。选中的元素可主动引用到会话草稿。保存到设计库的组件可跨会话找回，从库中移除条目会保留源文件。受管 Agent 可通过会话专用接口打开组件，源码修改由右侧预览实时显示。[设计插件](requirements/design-plugin-live-preview.md)

在插件市场安装并授权「设计」后，设计画布与浏览器共用全局工具区的标签和分屏。切换终端时，可见画布跟随当前终端，浏览器和收起状态保持。「新建设计」也能在普通文件夹中创建独立 React 画布。没有工作区时仍可创建或从独立设计库打开，从插件市场安装「设计」后可离线预览。风格库保留为后续规划，用于浏览视觉示例和从选定风格新建作品，目录和创建接口已定义。[下一阶段开发重点](requirements/design-plugin-live-preview.md#下一阶段开发重点) · [设计主页的风格库](ideas/design-style-catalog.md)

工具箱中的[飞书文档](feishu-docs.md)可预览当前迭代摘要，再发布到指定飞书文件夹。[Build Apple Apps](build-apple-apps.md)使用所选 Xcode 工程与 iPhone 模拟器构建、运行和预览 iOS 应用。

## Design

历史、运行配置和终端区在首次显示或恢复时加载。右侧工具跟随悬停、聚焦或打开请求加载，设置中的模型、用量和终端管理跟随所选页签加载。Note 索引只预热活动工作区或工作树。「轻量模式」统一控制工作台动效和内存占用。它按需加载工具、回收文件缓存，减少屏幕外的消息视图，并暂停 JavaScript 与 TypeScript 编辑器的后台语言服务。[开关与实测](long-session-performance.md#轻量模式) · [Windows 启动实测](long-session-performance.md#工作台启动内存优化)记录驻留内存与首次访问耗时，[macOS 实测](long-session-performance.md#macos-优化与复测)记录活跃终端快照共享、工具首用与窗口失焦后的物理内存。

工作区和全局工具各有自己的布局与焦点。单窗格的纯终端会话优先从左栏切换。分屏时，项目窗格标题可切换或移动会话。工具窗格用横向标签切换已打开的工具，从标题栏「运行」旁的开关可收起和恢复整个工具区。[分屏与标签](pane-tab-reorder.md)维护拖动和恢复，[右侧工具区](right-dock.md)维护点击浮出、拖动位置、拉伸大小和固定栏宽度。新建会话、历史页与活动会话共用标题栏入口。浮出工具保留主区的位置和宽度，固定后才分配右栏空间。终端、文件树与对话中的文件在工具区的「文件预览」标签或所属工作树的已有浮窗中打开。文件标签与草稿归[统一文件窗口](unified-file-window.md)。PDF、Office、Markdown、HTML 和源文件按类型使用[共享查看器](file-editor-experience.md)；旧[产物工作区](product-workspace.md)已退役。

[预览编辑窗口显示风格与外壳 UI 对齐方向](./preview-editor-display-style.md)记录 opencode 文件编辑显示调研：diff 与普通编辑显示同批向“行号色带 + 超淡行底色 + 不变区折叠”收敛（正常显示同批适配），与无色块设计语言同构。外壳 UI 对齐（滑动指示块 tab、共享控件的中性选中态、MonacoViewer 令牌化）与 A–D（正文薄纱/gutter 色带/词强调 1:4、编辑行高 24px、比较行高 20px、缩进 2 空格、不变区折叠、改动代码与行号同色、同源 +N/−N 徽标）已落地，竖条与缩进参考线经视觉复核撤除/禁用、tab 关闭钮可见性与悬浮反馈补齐；文件树红绿 git 状态色保持独立。

普通终端对话与 SuperAgent 复用输入和展示组件，各自按真实会话能力提供命令和操作。[双模式专题](terminal-dialog-dual-mode.md)维护各引擎的适配、审批、恢复与历史读取。分页历史沿用对话排版，同轮过程默认折叠，长消息可原位展开。[长对话显示与滚动](long-session-performance.md)

[会话工具快捷选择与 SuperAgent 设计预览](ideas/conversation-tool-shortcuts.md)维护普通终端和 SuperAgent 的 `#` 能力标签、按 Worker 工作树打开预览，以及工具区内会话与预览并排或返回的规则。

Codex 原生计划和 Claude 任务共用只读计划卡。每轮回复下方保留最新计划和已修改文件的数量。悬停回复底部的文件摘要可预览路径，点击「查看改动」在右侧按回执顺序列出文件，首次打开时全部收起，点文件名查看差异。Codex 还能从已确认的原生回执恢复历史计划，并在分页历史内按轮次显示文件。数据边界与验证见[轮次附件](./terminal-dialog-dual-mode.md#轮次附件的显示与历史恢复)。

自动化侧栏默认独立显示。点击小眼睛会连接对话，已有且可用的 SuperAgent 标签会被唤出，否则展开 Island 并避让面板，窄窗上下排列。联动时以反色眼睛、标题带和中性轮廓显示连接。关闭、显式收起或切换侧栏后解除连接，会话及草稿保留。界面约定与验证归[自动化专题](./ideas/automation-platform.md#承载方式与界面)。

[通知和眼睛行为](tasks/island-behavior-system.md)维护手势、通知队列与运行反馈。[备忘录](../knowledge/user-todo-janus.md)管理文件、星节点和 Chat 工具，工作台负责其布局与入口。

启用圆桌插件后，点 Island 聊天输入栏的「圆桌」，正文切换为 Janus 主持的二维圆桌。加载时，Janus 气泡里的三个点依次跳动。普通会话栏收起，用户在原输入框拟题，并可调整关联工作区。顶栏「会议记录」可按最近活动找回以往的讨论。已有会议时，这里显示「回到圆桌」。提交议题后，席位像移入发言区。讨论按轮次配对呈现提案和质疑，主持人问题留在输入区上方。左侧工具栏切换备忘录和会议纪要。纪要随讨论修订，关联的工作区写在文稿中，随正文一起复制或导出。切到纪要顶部的「讨论依据与采纳」可回到相应轮次核对原话。[二维圆桌与高保真预览](ideas/roundtable-discussion-mode.md)

[主题机制](theme-system.md)维护应用与插件使用的语义颜色和共享样式。[插件契约](plugin-contract-v1.md)维护授权、命令、视图及服务边界；平台交付范围由[阶段计划](../planning/plugin-platform-roadmap.md)跟踪。工程 Note 的命名空间历史归[文档模块](../blueprint/documents/history/own-notes-namespace.md)。

## Acceptance criteria

以下为 2026-09-26 整理的历史验收，原编号、条文与勾选状态保留给已有 Task。篇数与迁移样例记录不代表当前范围。

- [x] AC-1: 本域 31 篇直接子全部携带有效 parent。
- [ ] AC-2: own-namespace 生命周期对保留两篇，不判重复删除。
- [ ] AC-3: 历史迁移样例已清理（2026-09-27 随鹈鹕骑行 Note 一并移除），不再保留隔离样例。
