---
id: desktop-release-updater
role: decision
state: confirmed
inputs:
  - src/main/updater/service.ts
  - src/main/updater/guards.ts
---
# Windows 安装版更新

NSIS 安装版通过 GitHub Releases 检查更新。下载、校验和安装分阶段呈现，真正应用更新前需处理未保存内容和进程占用。便携版分开交付。
