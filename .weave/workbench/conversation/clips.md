---
progress:
  stage: done
  summary: "终端对话支持选取图文和表格、连续对照片段及逐条移除。片段与文件改动共用输入框上方的阅读区，切换时保留栏宽和输入框位置。"
id: workbench-conversation-clips
role: requirement
state: confirmed
inputs:
  - src/renderer/src/components/AgentSessionPane.tsx
  - src/renderer/src/components/AgentSessionPane.module.css
  - src/renderer/src/components/ConversationSideChat.tsx
  - src/renderer/src/components/ConversationSideChat.module.css
  - src/renderer/src/components/ConversationFileChanges.tsx
  - src/renderer/src/components/ConversationClips.tsx
  - src/renderer/src/components/ConversationClips.module.css
  - src/renderer/src/components/conversation-clips.ts
  - src/renderer/src/components/chat/VirtualHistory.tsx
  - src/renderer/src/i18n/locales/zh-CN/terminal.json
  - src/renderer/src/i18n/locales/en/terminal.json
  - tests/e2e/conversation-clips.spec.ts
  - src/renderer/src/components/side-chat-selection.ts
  - src/renderer/src/components/ConversationHistoryBrowser.tsx
checks:
  capture:
    proof:
      basis: 5ec31856b42468e3ee5877bec2ff7d3f16c0ee05f18b88a89914f0ad6ec86d2e
      method: "Playwright conversation-clips.spec.ts 选区、Alt 点击和拖放追加片段，核对重复定位、拖动和键盘排序、移除最后一条后收起。"
      result: pass
    expect: 平时隐藏对照入口。选中助手正文可直接贴到右侧，也可拖放选区或用 Option / Alt 点击段落。能连续添加、去重、排序、逐条移除，最后一条移除后自动关闭。
  content:
    proof:
      basis: 11fe0a3f8648986b95477ae5323a400596b01303b2f2a0550e459df161fb23f6
      method: "Playwright conversation-clips.spec.ts 选取表格单元格、跨段图文及独立图片，验证表头、对齐、局部横向滚动、大图预览、默认无边框阴影和悬停操作。"
      result: pass
    expect: 一次选取形成一个片段。跨段图文保留原顺序和排版，表格保留表头、列对齐和局部横向滚动。可单独添加图片并查看大图。片段间用留白，悬停或键盘聚焦时显示操作。
  reading:
    proof:
      basis: 3cca4c4f48f73dbacf58ba97dbd884e40e2464a1a4963fc8a87c20d944d31d8d
      method: "Playwright conversation-clips.spec.ts 在 48 轮对话中固定旧回复、追加流式输出、定位回收的原文，误差小于 3px。检查原草稿、上下文、快照和切换线程清空。"
      result: pass
    expect: 片段保留选取时的内容，支持查看上下文和定位原文。主对话阅读旧消息时不因添加对照或后续流式输出跳到末尾，输入草稿保持不变。
  review:
    proof:
      basis: 11f768219363aa5093b45bdaa812511b28d1af326dfcfca079dd0da29693a496
      method: "Playwright conversation-clips.spec.ts 在主对话和分页历史切换片段和展开的改动，核对差异选区、侧聊、切回后滚动位置分别为 120px 和 250px，查看改动期间仍能追加片段。"
      result: pass
    expect: 当前会话和分页历史的文件改动与对照可切换，已展开的改动保持可读。查看改动、选中差异和打开侧聊不会添加或清空片段。
  layout:
    proof:
      basis: 5174c2614417276da95946891fd9436cf85def1c98b06e2f1509a2c719f46ef6
      method: "Playwright conversation-clips.spec.ts 比较主对话和分页历史切换前后的面板、输入框边界，调宽后两页位置相同。1280px 窗口输入框始终宽 800px、左距 240px。验证 475px 上下排列、浮动和停靠、动效和减少动态效果。"
      result: pass
    expect: 对照区沿用会话主题，可调宽、浮动和停靠。当前对话和分页历史中，停靠的片段与文件改动共用输入框上方的阅读区，切换时保留面板宽度和输入框位置。窄窗口仍能阅读主对话。打开和更新有短动效，减少动态效果时关闭动效。
---
# 对话片段对照阅读

在终端的结构化对话中，用户可以把之前的回答放到右侧边读边工作。选区菜单沿用「在侧聊中问」，增加「贴到右侧」。每次操作直接追加一个片段，同一条回答中跨段选取的文字、表格和图片按原顺序一起保留。重复选取相同位置会定位已有片段，相同文字在不同来源可以分别保留。

悬停表格或图片时，可以直接点「贴到右侧」。在单元格中选取内容会保留整张表格。普通点击图片仍可查看大图。对照区按原文连续排版，片段之间留白，去掉重复标题、边框和色条，不生成摘要。移除、排序和回看操作仅在需要时显示。

对照区和主对话独立滚动。停靠时，片段与文件改动共用阅读区右栏。拖动分隔条只调整阅读区，底部输入框保持原来的位置和宽度。切换时保留右栏宽度、片段和文件展开状态。浮动时可拖动标题栏。窄窗口上下排列。片段是当前会话视图内的只读快照，保留文字和基本排版，不写入草稿或模型上下文。
