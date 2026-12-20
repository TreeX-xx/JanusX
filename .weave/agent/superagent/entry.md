---
id: agent-superagent-entry
role: decision
state: confirmed
inputs:
  - src/renderer/src/components/janus/SuperAgentWorkersTool.tsx
  - src/renderer/src/components/janus/WorkerDockRail.tsx
  - tests/unit/superagent-work-ui.test.ts
  - src/renderer/src/components/janus/SuperAgentWorkspace.tsx
  - src/renderer/src/components/janus/SuperAgentBoard.tsx
  - src/renderer/src/components/janus/WorkerTile.tsx
  - src/renderer/src/components/janus/WorkerConnections.tsx
  - src/renderer/src/components/janus/workerBoard.ts
  - src/renderer/src/components/janus/workDetailSnapshot.ts
  - src/renderer/src/components/janus/useSuperAgentWorkFeed.ts
  - tests/unit/superagent-board.test.ts
  - tests/unit/conversation-topics-ui.test.ts
  - tests/e2e/desktop-superagent.spec.ts
---
# 插件入口与 Worker 预览

终端选择页、工具菜单、Island 和恢复入口跟随插件启用状态。停用时收起相关标签，保留用户偏好。工作卡和通知打开对应项目与执行实例，预览分屏不改变原始工作归属。

## 对话里的工作区

当前会话及其话题的工作卡在 SuperAgent 分栏内展开。归属来自明确的流程、原始输入或投递记录，背景引用不产生归属。总览仍可手动打开。主对话、工作卡和并行话题共用底部输入框。放大、查看详情、点进度或切换编排线都不改投递目标。点卡片上的「补充」或用 @ 选择 Worker 可定向投递，目标失效时保留草稿。听写收尾期间切换目标会取消原转写。

进度点对应工作节点，卡片展示本轮输出、原生提问和审批。完成数跟随宿主状态。连线取自真实依赖，运行中仅查看和定位，暂停、恢复、停止走原流程控制。重新执行或派工版本变化后，旧报告不能充当本轮交付。缩略图只复用匹配同一工作和来源的 Design 缓存。

完整项目快照按工作建立索引。只返回摘要的宿主仍可按卡读取。按项目合并短时间内的调度、环境和流程通知，读取慢时保留一次后续刷新。原文记录、报告和用户操作及时更新。读取期间到达的原生输出逐工作合并，其他卡片仍能接收新结果。
