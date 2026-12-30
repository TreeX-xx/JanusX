---
id: workbench-island-notifications
role: decision
state: confirmed
inputs:
  - src/shared/notifications.ts
  - src/main/notifications/agent-notifier.ts
  - src/main/notifications/desktop-toast-window.ts
  - src/main/notifications/macos-notifications.m
  - src/main/notifications/macos-notifications.ts
  - src/main/ipc/settings-handlers.ts
  - src/renderer/src/components/NotificationSettingsPanel.tsx
  - tests/packaging/macos-notification-settings-smoke.mjs
  - tests/e2e/mac-notification-settings.spec.ts
  - src/main/remote-notifications/dispatcher.ts
  - src/main/companion/plugin-channel.ts
---
# 从运行事件到桌面通知

完成、失败和待批准事件进入主进程通知服务。按平台选择系统或独立通知窗口，保留来源终端和动作。点击通知时核验目标仍存在，再定位到原工作区。

## Mac 桌面提醒

在「设置 → 通知提醒」选择 macOS 系统通知或 JanusX 独立弹窗。旧配置继续使用系统通知。系统通知由 macOS 决定是否显示横幅，Electron 提交成功只能确认请求已发出。设置页用当前应用的身份读取系统授权及桌面提醒状态。关闭时提示用户打开系统设置或切换到独立弹窗，从系统设置返回后刷新权限并保留未保存的修改。

独立弹窗在当前屏幕右下角显示 8 秒，无需系统通知权限。窗口显示时不激活工作台，点击卡片才返回来源。两种方式共用完成、失败和时长设置，默认过滤不足 30 秒的任务。Windows 和 Linux 继续优先使用独立弹窗。

「发送测试通知」只预览当前选择，跳过任务时长限制，不保存配置、不触发远程提醒。已知系统权限或桌面提醒关闭时，暂停系统通知测试。测试失败时直接报告结果，避免其他通道的提示掩盖失败。
