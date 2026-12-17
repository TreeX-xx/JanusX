---
id: workbench-splits
role: decision
state: confirmed
inputs:
  - src/renderer/src/extensions/builtins.tsx
---
# 项目和全局工具的独立分屏

外层分隔项目区与全局工具区，内部各有分屏树。项目切换恢复项目自己的树和比例，工具树保持。标签只能在来源区域内排序、靠边分屏或合并。移动工具时复用实例，避免运行状态丢失。
