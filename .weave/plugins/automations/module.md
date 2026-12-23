---
id: plugins-automations
role: module
state: confirmed
dependsOn:
  - workspace
inputs:
  - plugins/automations/manifest.json
  - src/renderer/src/extensions/plugin-runtime.tsx
---
# 自动化与提醒

管理提醒、定时 Agent、Git 分支审查和本地文件夹的增量审查与汇总。

## 计划的运行目标
<!-- weave: architecture id=structure -->

会话可以起草计划，用户确认保存和启用。调度器按触发规则运行。Git 分支与本地文件夹可以共用周期，各目标独立记录进度，最后按批次汇总。
