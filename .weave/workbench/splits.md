---
id: workbench-splits
role: decision
state: confirmed
inputs:
  - src/renderer/src/extensions/builtins.tsx
  - src/renderer/src/components/GlobalToolsLayout.tsx
  - tests/e2e/global-tools.spec.ts
  - tests/e2e/blueprint-local.spec.ts
---
# 项目和全局工具的独立分屏

外层分隔项目区与全局工具区，内部各有分屏树。项目切换恢复项目自己的树和比例，工具树保持。标签只能在来源区域内排序、靠边分屏或合并。移动工具时复用实例，避免运行状态丢失。

拖动项目区和工具区之间的分隔条时，蓝图 Plus 等原生视图保持挂载，随窗格更新位置和尺寸。仅改变宽度或分屏比例时不触发遮挡。区域展开或收起的过渡动画仍临时遮挡工作区原生视图，避免盖住相邻内容。
