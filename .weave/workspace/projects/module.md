---
id: workspace-projects
role: module
state: confirmed
dependsOn:
  - workspace-worktrees
inputs:
  - src/main/project/index.ts
  - src/renderer/src/components/ProjectLauncher.tsx
---
# 项目配置与运行

在当前项目或指定工作树发现可运行目标，维护启动配置、测试命令、运行进程与日志。

## 配置与进程
<!-- weave: architecture id=structure -->

项目服务识别当前目录的可运行目标。配置助手在受限工具内提出修改，保存前核对差异。保存、测试和启动分别触发，切换项目不迁移已有进程。
