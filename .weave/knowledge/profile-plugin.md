---
id: knowledge-profile-plugin
role: decision
state: confirmed
inputs:
  - plugins/personal-profile/manifest.json
  - plugins/personal-profile/src/view.tsx
  - tests/unit/personal-profile-plugin.test.ts
---
# 个人画像插件的生命周期

从插件中心安装并启用个人画像后，宿主接入工作台、右栏和设置。来源和候选事实存入插件私有目录。旧数据按允许的个人范围导入，停用后停止相关采集与召回，手动备忘录仍可使用。
