---
id: workbench-appearance
role: module
state: confirmed
inputs:
  - src/renderer/src/components/AppSettingsModal.tsx
  - packages/ui/src/index.tsx
---
# 设置、主题与入门

管理设置页导航、共享控件、主题、背景和首次使用引导。

## 外观的应用范围
<!-- weave: architecture id=structure -->

设置页按需加载分类。窗口创建时先设首屏底色，运行时把主题变量同步到主窗口、编辑器和插件。业务行为由设置项所属服务处理。
