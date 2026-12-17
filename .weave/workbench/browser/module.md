---
id: workbench-browser
role: module
state: confirmed
inputs:
  - src/main/browser/surface-manager.ts
  - src/main/browser/control-service.ts
---
# 内置浏览器与桌面控制

管理网页在工作台中的嵌入、独立浏览、元素选取，以及会话获准调用的浏览器和桌面操作。

## 页面与授权
<!-- weave: architecture id=structure -->

页面管理器持有浏览实例，工作台负责尺寸、位置和遮挡。浏览器控制面向指定页面，系统桌面控制独立授权。选取元素可加入会话草稿，后续编辑受目标会话权限限制。
