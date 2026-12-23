---
id: terminal-cli-shell
role: decision
state: confirmed
inputs:
  - src/main/terminal/presets.ts
  - src/main/ipc/handlers.ts
  - tests/e2e/desktop-smoke.spec.ts
---
# 普通终端的 Shell 与冷启动

在终端管理中确认检测结果，或添加自定义可执行文件及参数。Windows 可选择 Git Bash。普通终端按配置档启动，后台命令和同步执行复用环境判定。启动失败要保留实际原因。布局恢复不重复拉起已绑定的进程。
