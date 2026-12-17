---
id: knowledge-memo
role: module
state: confirmed
inputs:
  - src/main/memo/service.ts
  - src/renderer/src/stores/memo.ts
---
# 备忘录与里程碑

管理用户主动编辑的备忘录、星节点、记录和线性里程碑。

## 编辑与对话
<!-- weave: architecture id=structure -->

服务维护文稿、星节点和修订，界面保存选择与草稿。发起讨论时固定目标，更新前核对修订。随后切换节点不会改变已发送请求的归属。
