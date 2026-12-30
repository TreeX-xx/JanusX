---
id: workbench-appearance-settings
role: decision
state: confirmed
inputs:
  - scripts/check-ui-controls.mjs
  - plugins/shared/settings-page.tsx
  - tests/e2e/builtin-settings-contract.spec.ts
  - src/renderer/src/components/WorkspaceStoragePanel.tsx
  - src/renderer/src/components/WorkspaceDataPanel.tsx
  - src/renderer/src/components/LegacyHooksCleanup.tsx
  - tests/unit/workspace-storage-ui.test.ts
---
# 共享设置控件与导航

宿主与官方插件共用 @janusx/ui 的输入、选择和设置布局。深链先定位目标分区，再恢复焦点。预览主题与保存偏好分开，取消时恢复原选择。

## 数据管理

设置页统一显示页面标题。工作区列表把名称、路径和状态放在一起，右侧提供关联操作，展开「存储与清理」后可按需计算占用。移除与清理需要在对应工作区内确认。

「旧版维护」单独列出旧 Hook 清理和[工作区数据迁移](../../workspace/storage.md)。从升级提示选择「前往迁移」时，等工作区列表加载后展开并聚焦迁移区，迁移仍需用户主动执行。
