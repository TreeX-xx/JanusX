---
id: workspace-runtime
role: decision
state: confirmed
inputs:
  - src/shared/shellProfiles.ts
  - src/main/terminal/manager.ts
  - tests/e2e/workspace-import.spec.ts
---
# 本机、WSL 与 SSH 运行边界

JanusX 桌面运行在本机。工作区记录运行时类型和连接目标，终端、文件、Git 和会话沿用该目标的路径与执行能力。连接失败时保留诊断，不能把远程操作静默改成本机执行。
