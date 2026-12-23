---
id: terminal-cli-cli-setup
role: requirement
state: draft
progress:
  stage: active
  summary: 已有 CLI 检测、安装和升级入口，多位置安装与配置切换保护仍需完善。
rules:
  - terminal-cli-cli-manager
sources:
  - path: .weave/blueprint/documents/assets/requirements-373a503e.md
    at: 外部 CLI 的安装与模型配置 · 旧版勾选 0/5
    sha256: 67e07e25c4014c1eb30cfe7b739adf663c84a4059da9641ad902bb9187339e34
inputs:
  - src/main/notifications/agent-hook-config.ts
  - src/main/terminal/presets.ts
  - src/main/external-cli/installer.ts
  - tests/e2e/local-cli-setup.spec.ts
checks:
  ac-1:
    expect: A Claude Code detection panel reports installed version, latest version, and the broken-install state, with display matching the binary the user shell resolves.
  ac-2:
    expect: Activating a profile writes only the owned keys to `~/.claude/settings.json`, preserves all other fields, leaves a timestamped restorable backup, and verifies by re-reading the live file.
  ac-3:
    expect: Two concurrent activate calls cannot interleave。the second observes the first write (SerialQueue coverage with a regression test).
  ac-4:
    expect: An upgrade across two installed locations shows the confirm dialog with per-location source, path, default marker, and exact command before anything executes.
  ac-5:
    expect: Every borrow maps to the named JanusX file above。no mechanism floats without a landing point, and no vendor runtime dependency enters the tree through this note.
---
# 外部 CLI 的安装与模型配置

在同一入口完成可用性检查、安装、版本管理和模型配置，逐项显示当前工具能执行的动作。操作结束后可核对实际使用的命令与连接。
