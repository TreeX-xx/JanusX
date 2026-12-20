---
id: workbench-files-tree
role: decision
state: confirmed
inputs:
  - src/main/ipc/file-tree-ignore.ts
  - src/renderer/src/components/FileExplorerTool.tsx
  - src/renderer/src/components/file-tree/FileTreeItem.tsx
  - src/renderer/src/components/file-tree/file-tree.module.css
  - tests/unit/file-classification.test.ts
  - tests/e2e/workbench-performance.spec.ts
---
# 切换工作区时加载文件树

以有效工作树为请求边界。目录结果返回时核对请求和工作树身份，忽略迟到结果。展开与选择状态按作用目录保存，避免新项目短暂显示旧文件。

文件树在右侧工具区按名称或路径搜索，清除搜索后保留手动展开状态。单击目录展开或折叠。单击文件只选中，双击或按 Enter 打开。用户将文件拖到对话输入框中插入引用。文件树不显示引用按钮或底部草稿区。

文件和目录的行高统一为 28px。文件行右侧用绿色加号和红色减号显示增删行数，省略零值。没有行数时显示 Git 状态，重命名与冲突保留专用标记。点击统计或状态标记查看对应的 Git 差异。折叠目录显示变更文件数，绿点和红点分别表示有新增和删除。
