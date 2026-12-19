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

蓝图 Plus 读取当前工作树的脉络文档，左栏常驻项目总览、需求看板、想法地图和项目资料，下方列出已保存的[专属视图](knowledge-to-delivery.md)。总览提供工程依赖，选择内容后可从阅读面板底部聚焦关联或追溯路径。旧蓝图仍可查看历史 Note。

[安装与诊断](install.md) · [主题和资料](documents/topics.md) · [MCP 接口](mcp.md) · [重构进展与验收](roadmap.md) · [交付需求](knowledge-to-delivery.md) · [时间旅行](time-travel.md)

## 视图如何共用原文
<!-- weave: architecture id=structure -->

[脉络 MCP](../plugins/weave.md)按所选工作树提供索引和版本化原文。总览按工程模块进入，需求按工程进度分组，详情提供前置条件和验收记录，聚焦图沿明示关系切换，追溯视图保留起点。编辑先预览差异，提交前复核权限、工作树和原文摘要。

## 项目资料

模块 assets/ 里的原件即使没有引用也可以浏览。可按模块和扩展名筛选，切换网格和列表。导入 Markdown、TXT 或 JSON 先核对内容和目标模块，相同内容复用原件，同名新版另存。已收录的图片和 PDF 按索引版本读取，超出预览范围可在工作区打开。

聚焦图沿用原画布的方向、虚实线和缩放。多篇文档引用同一原件时，追溯一次展示一篇的设计约束、实现与验收，可切换引用文档。通过面包屑返回原页面，后退逐步恢复浏览位置。

## 模块识别与选中反馈

总览、需求卡和详情按模块标识生成相同的小图形，模块名仍是识别依据。卡片沿用工作台中性色，少量颜色提示模块和阶段。选中时显示通向详情的短线，悬停有局部亮度变化。开启减少动态效果后保留静态选中提示。
