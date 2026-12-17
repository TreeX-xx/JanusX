---
id: agent-superagent-entry
role: decision
state: confirmed
inputs:
  - src/renderer/src/components/janus/SuperAgentWorkersTool.tsx
  - src/renderer/src/components/janus/WorkerDockRail.tsx
  - tests/unit/superagent-work-ui.test.ts
---
# 插件入口与 Worker 预览

终端选择页、工具菜单、Island 和恢复入口跟随插件启用状态。停用时收起相关标签，保留用户偏好。工作卡和通知打开对应项目与执行实例，预览分屏不改变原始工作归属。
