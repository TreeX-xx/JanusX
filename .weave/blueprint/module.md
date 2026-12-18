---
id: blueprint
role: module
state: confirmed
dependsOn:
  - plugins
  - workspace
inputs:
  - plugins/blueprint/src/ui/plus.tsx
---
# 蓝图 Plus 与工程知识

蓝图 Plus 读取当前工作树的脉络文档，提供模块导航、需求看板、想法地图、工程依赖、[专属视图](knowledge-to-delivery.md)、关联聚焦和原文追溯。旧蓝图仍可查看历史 Note。

[安装与诊断](install.md) · [主题和资料](documents/topics.md) · [MCP 接口](mcp.md) · [重构进展与验收](roadmap.md) · [交付需求](knowledge-to-delivery.md) · [时间旅行](time-travel.md)

## 视图如何共用原文
<!-- weave: architecture id=structure -->

[脉络 MCP](../plugins/weave.md)按所选工作树提供索引和版本化原文。总览按工程模块进入，需求按工程进度分组，详情提供前置条件和验收记录，聚焦图沿明示关系切换，追溯视图保留起点。编辑先预览差异，提交前复核权限、工作树和原文摘要。

## 模块识别与选中反馈

总览、需求卡和详情按模块标识生成相同的小图形，模块名仍是识别依据。卡片沿用工作台中性色，少量颜色提示模块和阶段。选中时显示通向详情的短线，悬停有局部亮度变化。开启减少动态效果后保留静态选中提示。
