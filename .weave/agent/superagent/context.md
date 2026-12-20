---
id: agent-superagent-context
role: decision
state: confirmed
inputs:
  - src/main/janus/superagent/context.ts
  - src/main/janus/superagent/context-reader.ts
  - tests/unit/superagent-context.test.ts
  - src/main/janus/superagent/desktop-service.ts
  - src/main/janus/superagent/desktop-chat-turn.ts
  - tests/unit/superagent-desktop-dispatch.test.ts
---
# 工作卡、原文召回与上下文预算

工作卡记录当前归属、宿主事实、用户输入与压缩背景。需要具体细节时回到持久化原文，引用要可定位。上下文接近预算时优先保留当前任务及最新补充，缺失材料应明确说明。

桌面端首次无条件查询工作目录时最多返回二十项，后续可按位置翻页或搜索。工作卡和读取原文的工具结果须在模型工具输出上限内保留完整结构、版本和续读位置。大页按已读取的版本缩小范围，继续遵守更小的模型预算。
