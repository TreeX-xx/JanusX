---
id: blueprint-workspaces
role: module
state: confirmed
dependsOn:
  - workspace
inputs:
  - src/main/plugins/weave-workbench.ts
---
# 蓝图工作树与初始化

识别当前工作树的知识目录与访问权限，处理切换、异常和首次初始化。

## 切换和恢复
<!-- weave: architecture id=structure -->

宿主先确认项目和根目录并检查插件授权。空目录可预览创建 .weave/module.md，索引异常需先定位出错文件。切换后取消旧等候并核对新根，禁止旧页面向新根提交。
