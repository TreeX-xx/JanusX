---
id: workbench-dialogs
role: decision
state: confirmed
inputs:
  - src/renderer/src/components/TerminalArea.tsx
  - src/renderer/src/components/ui/HoldToConfirm.tsx
  - tests/e2e/external-cli-settings.spec.ts
  - tests/e2e/desktop-smoke.spec.ts
  - tests/unit/planche-theme.test.ts
---
# 关闭按钮和弹窗交互

关闭按钮的命中区域覆盖可见控件，点击不穿透到标签。弹窗复用 ModalFrame 的进入动效与焦点行为，退场后将焦点交回触发位置。

侧栏固定且单窗格只含终端时，会话名称旁直接显示 ×。长按 1 秒结束当前会话，按住时显示进度。短按、移出按钮、窗口失焦或切换会话都会取消。分屏和混合内容仍通过窗格菜单切换或关闭内容。手动打开 Codex Live 的入口保留在工具箱，会话和窗格菜单不列出该项。
