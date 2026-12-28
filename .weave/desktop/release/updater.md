---
id: desktop-release-updater
role: decision
state: confirmed
inputs:
  - src/main/updater/service.ts
  - src/main/updater/guards.ts
  - src/renderer/src/components/UpdaterBadge.tsx
  - src/renderer/src/components/UpdaterBadge.module.css
  - tests/unit/updater/ui.test.ts
---
# Windows 安装版更新

NSIS 安装版通过 GitHub Releases 检查更新。下载、校验和安装分阶段呈现，真正应用更新前需处理未保存内容和进程占用。便携版分开交付。

标题栏使用 30 × 30 像素的无文字按钮。发现新版显示上箭头和底线，下载时外圈显示进度，校验时显示旋转弧线，待安装显示实心勾号，下载失败显示感叹号。无更新时隐藏。悬停提示和无障碍名称提供版本或进度，点击进入设置的关于页，下载与安装仍需分别确认。
