---
id: workbench-appearance-theme
role: decision
state: confirmed
inputs:
  - src/shared/theme/definition.ts
  - src/shared/theme/janus-artwork.ts
  - src/shared/theme/tokens.ts
  - src/renderer/src/lib/editor/theme.ts
  - tests/unit/editor-theme.test.ts
  - tests/unit/theme-registry.test.ts
  - tests/unit/white-theme.test.ts
---
# 主窗口和编辑器的首屏主题

创建窗口前读取持久化主题，将画布色和明暗方案传至窗口与初始 HTML，准备绘制后再显示。React 及各查看器沿用同一组主题变量，主窗口和独立编辑窗口都要检查浅色闪屏。

## 工作台交互配色

经典黑和纯白的通用强调色、主按钮及焦点沿用工作台的中性色。普通输入框、终端和文件编辑器共用选区底色。编辑器按主题更新界面色与语法色，保留查找面板、光标和撤销历史。Janus 字标的彩色笔画使用独立的 `wordmark-accent`，新增控件使用通用交互令牌。石板色保留纸面和朱红，插件主题可覆盖强调色。状态、差异和图表继续用颜色传递含义。

修改主题源后用 `npm run theme:css` 同步应用和插件 SDK，再用 `npm run theme:check` 核对生成结果与新增的固定色值。
