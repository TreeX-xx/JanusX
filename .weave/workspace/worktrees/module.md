---
id: workspace-worktrees
role: module
state: confirmed
dependsOn:
  - workspace
inputs:
  - src/main/git/worktrees.ts
  - src/main/ipc/worktree-handlers.ts
---
# Git 工作树与作用目录

在同一个已登记项目下发现、创建、选择、合并和删除工作树，使并行任务可以使用各自的目录与分支。

## 工作树选择的影响
<!-- weave: architecture id=structure -->

Git 服务读取已登记的工作树，按平台归一化路径。新终端、文件树和运行配置使用当前选择。创建、删除、合并和推送分别触发，删除工作树时可保留分支。
