---
{
  "schema": "harness-note/2",
  "id": "6ed59dc7-d4eb-4a6a-a46c-b08f2c086614",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-12-12",
  "updated": "2026-12-16T16:59:11.950Z",
  "moduleState": "implemented",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/19cd1394-b2cb-4819-8fde-5f12de16574c",
  "codeRefs": [
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/components/AgentSessionPane.tsx",
      "role": "entry"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/components/AgentComposer.tsx",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/shared/conversation-capabilities.ts",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/terminal/conversations.ts",
      "role": "implementation"
    }
  ]
}
---

# 终端对话与消息交互

## Responsibility

让同一个原生会话在终端和结构化对话之间切换。输入、审批、历史和工具结果按引擎能力展示，切换视图保留会话归属。

## Design

[会话面板](../../../../src/renderer/src/components/AgentSessionPane.tsx)和[输入区](../../../../src/renderer/src/components/AgentComposer.tsx)消费[能力声明](../../../../src/shared/conversation-capabilities.ts)。[主进程适配器](../../../../src/main/terminal/conversations.ts)分派原生命令、后续输入和审批，恢复时由[记录服务](../../sessions/records/module.md)校验历史与目标目录。

跨工作区分屏时草稿和待回答的问题跟随各自会话。回复中的计划、文件差异和工作过程按轮次展示。可用命令和历史恢复差异见[终端与对话双视图](terminal-dialog-dual-mode.md)，工具调用与过程折叠见[工作时间线](requirements/chat-work-timeline.md)。

### 会话内嵌预览

[会话正文](../../../../src/renderer/src/components/chat/ChatContent.tsx)仅为助手回复启用[内嵌预览](../../../../src/renderer/src/components/chat/InlinePreview.tsx)。流式输出中等待 Markdown 围栏闭合，闭合后在原位置展示，后续段落继续输出。中断时未闭合的内容、无效图表和超限内容保留代码。用户消息、普通代码块和文件链接保持原有行为。分页历史按同样规则从完整代码块生成预览，重新挂载后交互状态复位。

- `mermaid` 在隔离页面中按需加载随包提供的本地渲染器，结果以 SVG 图片展示。可缩放或切换源码，不依赖工具箱插件。最多 50,000 个字符和 500 条边。
- `chart` 接受 JSON，例如 `{"type":"bar","labels":["周一","周二"],"data":[12,18]}`。支持折线图 `line`、柱状图 `bar` 和饼图 `pie`。前两种可用 `"series":[{"name":"访问量","data":[12,18]}]` 替代 `data`，最多 6 组、每组 200 个值。饼图使用单组非负数据，最多 24 项，总量须大于零。标签与数据一一对应。悬停、点击或方向键可查值，图例可切换系列或扇区。
- `html` 在无脚本沙箱中展示内联样式、内嵌图片与原生折叠等元素。内容区高为视口的 42%，限制在 180 至 420 像素，超出后在框内滚动。禁止外部资源、导航和提交表单。HTML 和图表源码各限 100,000 个字符。

[语音输入](ideas/voice-input.md)保留为后续方向。
