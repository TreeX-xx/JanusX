---
id: plugins-design
role: module
state: confirmed
dependsOn:
  - workspace
inputs:
  - plugins/design/manifest.json
  - src/main/design/preview.ts
---
# 设计画布与实时预览

让用户在工作台中预览本地组件、HTML 和项目页面，将选中元素引用到当前会话，或在独立画布上继续设计。

## 从选中元素到会话
<!-- weave: architecture id=structure -->

宿主按工作树解析组件和页面，预览服务可以复用。用户选取元素后主动加入会话草稿。设计库记录跨会话条目，移除登记保留源文件。独立画布可以脱离已有工程创建。
