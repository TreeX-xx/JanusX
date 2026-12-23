---
id: blueprint-navigation
role: module
state: confirmed
dependsOn:
  - blueprint-documents
  - blueprint-workspaces
inputs:
  - plugins/blueprint/src/ui/weave/Canvas.tsx
  - plugins/blueprint/src/ui/weave/Reader.tsx
---
# 模块导航与追溯

按模块逐级浏览，定位文档或章节，并沿访问历史返回。

## 从总览回到原文
<!-- weave: architecture id=structure -->

进入项目后展开直属模块和文档。依赖图只采用明确声明。选中主题或章节，右侧按需读取对应版本。追溯时可以打开来源、代码和验收记录，返回恢复选中项、画布和阅读位置。
