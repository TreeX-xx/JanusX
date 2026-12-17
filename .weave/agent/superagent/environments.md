---
id: agent-superagent-environments
role: decision
state: confirmed
inputs:
  - src/main/janus/superagent/environments.ts
  - src/main/git/controlled-worktree.ts
---
# 受管工作环境与 Git 批准

每项工作绑定检出目录、分支和预期提交。创建隔离工作树、合并、推送和清理分别规划。批准绑定具体操作及当时的仓库状态，执行前复核。目录、目标或提交变化时重新确认。
