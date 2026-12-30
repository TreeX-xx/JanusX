---
id: workspace-git
role: decision
state: confirmed
inputs:
  - src/renderer/src/components/GitPanel.tsx
  - src/renderer/src/components/git/GitChanges.tsx
  - src/renderer/src/components/git/GitChangeReader.tsx
  - src/renderer/src/stores/project-review.ts
  - tests/e2e/git-workbench.spec.ts
---
# 在右侧工具区审阅 Git 变更

仓库栏显示当前项目、分支与同步状态，分支提示显示上游。左右键切换全部变更、本轮与历史。历史与变更独立滚动。选中的视图、文件筛选和阅读位置跟随会话，提交草稿按工作树保留。拉取、推送、刷新和差异读取都核验当前有效工作树。

本轮按当前会话涉及的文件过滤，展示这些文件当前的 Git 差异。行内展开差异，可切换源码、打开文件或将文件引用加入对话。批量暂存与取消暂存仅作用于当前筛选结果。提交仍使用整个暂存区，筛选隐藏已暂存文件时需先查看全部暂存。
