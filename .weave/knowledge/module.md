---
id: knowledge
role: module
state: confirmed
inputs:
  - plugins/personal-profile/src/service.ts
  - src/main/personal-profile/port.ts
---
# 个人记忆与备忘录

个人画像插件维护经授权的个人来源与记忆。用户手动保存的备忘录和团队工程文档各自独立。

## 三类数据的归属
<!-- weave: architecture id=structure -->

画像插件保存授权采集的来源和候选事实。备忘录由用户主动编辑，独立于画像开关。项目约束、实现和验收维护在[工程知识](../blueprint/module.md)中。用户可以查看来源、纠正或遗忘个人事实。
