---
id: agent-superagent-context
role: decision
state: confirmed
inputs:
  - src/main/janus/superagent/context.ts
  - src/main/janus/superagent/context-reader.ts
  - tests/unit/superagent-context.test.ts
---
# 工作卡、原文召回与上下文预算

工作卡记录当前归属、宿主事实、用户输入与压缩背景。需要具体细节时回到持久化原文，引用要可定位。上下文接近预算时优先保留当前任务及最新补充，缺失材料应明确说明。
