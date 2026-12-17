---
id: agent-superagent-dependencies
role: decision
state: confirmed
inputs:
  - src/main/janus/superagent/workflow-engine-labels.ts
  - tests/unit/superagent-workflows.test.ts
---
# 多 Worker 的下游放行

只有报告覆盖当前派发版本和已投递输入、原生执行最终就绪且实例已确认结束，才可放行依赖该结果的下游。报告之后发生失败、中断或提前停止，父流程转为待处理。
