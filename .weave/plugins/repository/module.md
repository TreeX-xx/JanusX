---
id: plugins-repository
role: module
state: confirmed
dependsOn:
  - workspace
inputs:
  - plugins/repository/manifest.json
  - src/renderer/src/components/RepositoryPanel.tsx
---
# GitHub 与 GitLab 协作

提供 Issue、PR 和 MR 的浏览、讨论与操作。

## 仓库目标
<!-- weave: architecture id=structure -->

插件声明工具箱和右栏入口，宿主处理仓库解析及授权。面板可随工作区切换或固定项目。操作和草稿绑定面板选中的仓库，本地提交图和暂存由 Git 工作台处理。
