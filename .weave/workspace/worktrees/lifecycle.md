---
id: workspace-worktrees-lifecycle
role: decision
state: confirmed
inputs:
  - src/main/git/worktrees.ts
---
# 创建工作树与合并交付

从核验过的起点创建分支和相邻的独立工作树，路径冲突时重新选址。切换前确认目标属于当前仓库。Ship 合并前核对来源分支和目标状态，发生冲突时保留现场，清理前确认没有未提交内容。
