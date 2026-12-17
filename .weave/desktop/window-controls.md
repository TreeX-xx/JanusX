---
id: desktop-window-controls
role: decision
state: confirmed
inputs:
  - src/renderer/src/components/WindowControls.tsx
  - src/main/windows/register-window-ipc.ts
---
# 系统窗口与内部关闭按钮

窗口级控件遵循平台习惯。工具标签、面板和对话框的关闭只作用于自身。拖动区排除可交互控件，未保存内容走原有的确认流程。
