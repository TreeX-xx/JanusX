---
id: workbench-files-tree
role: decision
state: confirmed
inputs:
  - src/main/ipc/file-tree-ignore.ts
---
# 切换工作区时加载文件树

以有效工作树为请求边界。目录结果返回时核对请求和工作树身份，忽略迟到结果。展开与选择状态按作用目录保存，避免新项目短暂显示旧文件。
