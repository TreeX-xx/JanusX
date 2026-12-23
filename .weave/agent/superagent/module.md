---
id: agent-superagent
role: module
state: confirmed
dependsOn:
  - agent-models
inputs:
  - plugins/superagent/src/entry.ts
  - src/main/janus/superagent/desktop-service.ts
---
# SuperAgent 与受管 Worker

可选的 SuperAgent 插件协调多个项目的输入、工作项和 Worker。

## 工作归属与恢复
<!-- weave: architecture id=structure -->

输入落盘后，调度器按项目、容量和工作环境分派。桌面提供审批、目录和预览，执行引擎投递到对应线程。重启后先检查记录和实例状态，有副作用的步骤等待明确继续。
