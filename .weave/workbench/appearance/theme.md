---
id: workbench-appearance-theme
role: decision
state: confirmed
inputs:
  - src/shared/theme/definition.ts
  - src/shared/theme/janus-artwork.ts
  - tests/unit/white-theme.test.ts
---
# 主窗口和编辑器的首屏主题

创建窗口前读取持久化主题，将画布色和明暗方案传至窗口与初始 HTML，准备绘制后再显示。React 及各查看器沿用同一组主题变量，主窗口和独立编辑窗口都要检查浅色闪屏。
