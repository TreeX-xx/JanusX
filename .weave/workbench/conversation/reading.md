---
id: workbench-conversation-reading
role: decision
state: confirmed
inputs:
  - src/renderer/src/components/chat/diagram-image.ts
  - src/renderer/src/components/chat/DiagramView.tsx
  - tests/e2e/conversation-inline-previews.spec.ts
  - src/renderer/src/styles/globals.css
  - tests/e2e/codex-conversation.spec.ts
  - src/renderer/src/components/chat/ChatContent.tsx
  - src/renderer/src/components/viewers/reading.css
  - src/renderer/src/components/janus/PlanCard.module.css
  - src/renderer/src/components/janus/SuperAgentWork.module.css
  - src/renderer/src/components/janus/SuperAgentWork.tsx
  - src/renderer/src/components/janus/SuperAgentWorkspace.tsx
  - src/renderer/src/components/janus/SuperAgentTopics.tsx
  - src/renderer/src/components/janus/SuperAgentReply.tsx
  - src/renderer/src/components/janus/SuperAgentHistory.tsx
  - src/renderer/src/components/janus/useSuperAgentWorkFeed.ts
  - src/renderer/src/components/janus/JanusChat.tsx
  - tests/unit/superagent-presentation.test.ts
  - tests/unit/conversation-topics-ui.test.ts
  - src/renderer/src/stores/conversation-preferences.ts
---
# 对话阅读与 SuperAgent 编排计划

终端对话、问 Janus 和 SuperAgent 采用一致的阅读字号。正文、已发送消息、对话输入框和内嵌回答框沿用系统字体，默认字号 14px、行高 20px、字重 400。已保存的字号优先，调节字号时正文和输入框同步缩放。外观设置可单独调整对话字号，表格和代码随正文缩放。主对话阅读列和输入区最大宽度为 800px，窄屏需预留导航与滚动条空间。并排查看多个任务时保留分栏布局。

对话表格用横向分隔线和行悬停提示，保留 Markdown 的列对齐。普通表格优先适配分屏宽度，超宽内容只在表格内横向滚动。内嵌与浮窗 Markdown 预览、工具箱文稿和对话共用阅读样式。段落间距为 12px，粗体沿用正文色，行内代码跟随主题强调色。HTML 页面保留自己的样式。

SuperAgent 主对话把编排放在发起它的那轮回复下。回复尚未出现时先放在原输入下，折叠回答仍能查看编排。按项目和会话核对原始输入及消息标识，后续授权、同名任务和 Worker 报告不改变归属。已完成、已停止的编排默认收为一行，可用「查看编排」展开步骤。无法定位原消息的历史编排保留在「已有记录」中，发新消息或刷新时不追加到对话末尾。完成时的短暂提示单独处理。

SuperAgent 工作组确认卡和展开的编排记录卡共用图标列，标题、说明、步骤和底部操作文字起点对齐。步骤编号在标记内独立居中。编排计划按依赖顺序展示目标、步骤和等待原因。并行步骤宽屏并列，窄屏纵排，当前步骤与待决策状态保持可辨认。保留计划折叠选择、键盘操作和关联 Worker 的双向高亮。

## 对话内的 Mermaid 图表

图表在隔离环境中渲染，正文只加载静态 SVG 图片。根据图形自身的尺寸和可用列宽适配，小图居中且默认不放大。超过 520px 的长图可在正文中展开，滚轮缩放和拖动平移留给独立大图查看器。

流程图默认用 14px 系统字体、轻底色和细边框，普通矩形使用 8px 圆角。保留原始源码、流程方向、判断形状和显式配色。时序图等其他类型仍使用各自的节点样式。
