---
id: workspace-projects-launch
role: decision
state: confirmed
inputs:
  - src/renderer/src/services/workspace-launch-assistant.ts
  - src/renderer/src/components/ProjectLaunchAssistant.tsx
  - tests/unit/workspace-launch-assistant.test.ts
---
# 运行配置的读取、编辑与执行

agentX 负责 launch-config.get、edit、apply，以及检测、脱敏和校验。JanusX 接入工具轮次、审批和 config_change 表单。确认后才落盘，由现有项目运行服务负责启动进程。
