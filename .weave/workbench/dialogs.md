---
id: workbench-dialogs
role: decision
state: confirmed
inputs:
  - tests/unit/planche-theme.test.ts
---
# 关闭按钮和弹窗交互

关闭按钮的命中区域覆盖可见控件，点击不穿透到标签。弹窗复用 ModalFrame 的进入动效与焦点行为，退场后将焦点交回触发位置。
