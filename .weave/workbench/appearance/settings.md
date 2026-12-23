---
id: workbench-appearance-settings
role: decision
state: confirmed
inputs:
  - scripts/check-ui-controls.mjs
  - plugins/shared/settings-page.tsx
  - tests/e2e/builtin-settings-contract.spec.ts
---
# 共享设置控件与导航

宿主与官方插件共用 @janusx/ui 的输入、选择和设置布局。深链先定位目标分区，再恢复焦点。预览主题与保存偏好分开，取消时恢复原选择。
