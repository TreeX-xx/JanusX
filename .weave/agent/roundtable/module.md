---
id: agent-roundtable
role: module
state: confirmed
inputs:
  - plugins/roundtable/manifest.json
  - plugins/roundtable/src/workflow.json
---
# 圆桌讨论与会议纪要

由 Janus 主持多席位讨论。

## 会议流程
<!-- weave: architecture id=structure -->

插件提供席位与阶段定义。宿主管理发言顺序、只读取证范围和会议历史。用户在 Island 打开会议，按采纳依据修订纪要。纪要不授予写入或执行权限。
