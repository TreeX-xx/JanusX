---
id: plugins-automations-incremental-review
state: confirmed
inputs:
  - src/shared/automations.ts
  - src/renderer/src/components/automations/AutomationTargets.tsx
  - tests/unit/automation-folders.test.ts
---
# 增量审查与提醒

调度定义和执行记录分开保存。审查目标可以是本地文件夹、Git 仓库或指定分支。每个目标独立记录进度，一处失败要明确指出受影响的范围。用户可从面板核对目标与周期，再决定启用。
