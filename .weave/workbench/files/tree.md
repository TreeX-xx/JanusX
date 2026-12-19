---
id: workbench-files-tree
role: decision
state: confirmed
inputs:
  - src/main/ipc/file-tree-ignore.ts
  - src/renderer/src/components/FileExplorerTool.tsx
  - src/renderer/src/components/file-tree/FileTreeItem.tsx
  - tests/e2e/workbench-performance.spec.ts
---
# 切换工作区时加载文件树

以有效工作树为请求边界。目录结果返回时核对请求和工作树身份，忽略迟到结果。展开与选择状态按作用目录保存，避免新项目短暂显示旧文件。

文件树在右侧工具区按名称或路径搜索，清除搜索后保留手动展开状态。单击文件打开预览，点击 Git 状态标记转到对应文件的差异。当前会话可接收引用且与文件树处于同一工作树时，文件旁的加号将引用插入草稿。
