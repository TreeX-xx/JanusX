---
id: desktop-shutdown
state: confirmed
inputs:
  - src/main/index.ts
  - src/main/shutdown/AppShutdown.ts
  - tests/e2e/desktop-agy-conversation.spec.ts
---
# 退出与进程回收

关闭窗口、关闭终端和真正退出应用分别处理。退出前保存会话状态并等待受管进程结束。macOS 停止命令返回 EPERM 时复查目标进程和进程组，仍有活动成员就保留失败结果。独立 MCP 客户端有自己的生命周期。
