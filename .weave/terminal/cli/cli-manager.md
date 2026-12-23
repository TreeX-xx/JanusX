---
id: terminal-cli-cli-manager
role: decision
state: confirmed
inputs:
  - src/main/terminal/presets.ts
  - src/main/notifications/agent-hook-config.ts
  - tests/unit/cli-readiness.test.ts
---
# 外部工具检测、安装和配置切换

在目标环境解析命令、安装来源及版本。缺失和需要修复分开提示，执行后重新检测。macOS 图形进程与登录 Shell 的环境可能不同，排查时核对实际可执行路径、配置目录及原生会话存储。

## 写入边界
<!-- weave: decision id=config -->

按各引擎的文件格式和名称投影连接配置。保留不归 JanusX 管理的字段，失败时可回退。用户自己的凭据和工具登录状态独立处理。
