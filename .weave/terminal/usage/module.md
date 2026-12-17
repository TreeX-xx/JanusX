---
id: terminal-usage
role: module
state: confirmed
dependsOn:
  - sessions-records
inputs:
  - src/main/runtime-telemetry/coordinator.ts
  - src/main/runtime-telemetry/usage-ledger.ts
---
# 上下文与用量

从引擎原生会话记录提取用量和归属，分别提供当前会话的上下文读数、历史汇总与明细。

## 采集与展示
<!-- weave: architecture id=structure -->

协调器从原生历史来源扫描，账本按稳定身份聚合。路径重叠、归档副本和身份变化要去重。上下文、容量和消耗各有来源，缺数保持未知。
