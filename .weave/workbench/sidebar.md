---
id: workbench-sidebar
role: decision
state: confirmed
inputs:
  - src/renderer/src/right-tools/registry.ts
  - src/renderer/src/extensions/builtins.tsx
  - tests/unit/right-tool-dock.test.ts
---
# 右栏展开和空状态

活动工具决定内容和选中状态。浮层与固定右栏使用独立布局，收起过程中避免内容跳动。最后一个工具关闭后释放宽度，文件图标沿用共享映射。
