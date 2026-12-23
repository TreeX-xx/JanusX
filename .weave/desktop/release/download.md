---
id: desktop-release-download
role: decision
state: confirmed
inputs:
  - README.md
  - README.zh-CN.md
  - src/shared/ipc/updater.ts
  - src/main/ipc/updater-handlers.ts
  - electron-builder.yml
  - scripts/publish-win.mjs
  - scripts/check-mac-release.mjs
  - scripts/release-tag.mjs
  - docs/maintainers.md
  - tests/unit/publish-win.test.ts
  - tests/unit/updater/ipc.test.ts
---
# 下载页与发布产物

官网由 gh-pages 分支维护。中英文 README 和 Mac 客户端使用 `#mac-download`，保留已有客户端的 `#downloads`。页面从最新公开正式版按 tag 精确匹配 Windows x64 安装版、便携版和 macOS arm64 的 DMG、ZIP，缺件或查询失败时提供 Releases 入口。改动仓库或资源命名时复查已有客户端的下载路径。手动下载入口不启用 Mac 自动安装。

## 桌面版本发布

从同一 tag 分别运行 `stage:win` 和 `stage:mac`，只上传到同一草稿。Mac 端核对 ZIP 内应用签名、版本、架构和更新仓库。Windows 端保留便携包运行检查。两端各自生成 SHA-256 清单。

`publish:desktop` 和兼容入口 `publish:win` 必须核对两端安装包、blockmap、更新清单和 SHA-256 清单，复查 tag 与草稿后一次性公开。任一平台缺件、上传未完成或内容不符时停止。正式版使用 `latest.yml` 和 `latest-mac.yml`，beta 使用独立通道。插件市场目录独立校验和发布。
