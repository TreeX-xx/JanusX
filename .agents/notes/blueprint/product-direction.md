---
{
  "schema": "harness-note/2",
  "id": "51526e9f-b473-4f21-aa81-c70dd8654531",
  "kind": "idea",
  "lifecycle": "proposed",
  "created": "2026-10-09",
  "updated": "2026-12-12T05:32:43.864Z",
  "class": "simplification",
  "tags": ["knowledge","blueprint","review","personal-memory"],
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/f12d99b4-c116-48dc-96d9-e3ac74ae41cd",
  "relations": [
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/b0a0d944-7714-49c3-b748-e6183a31b1d8"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/ec7c6199-3c36-49b4-9b41-d06c3e11e724"}
  ]
}
---

# 工程文档与个人记忆的产品边界

## Intent

工程依据保存在项目 checkout 中，个人偏好保存在画像插件的私有数据中。两者分别控制访问、更新和清理。

## 已确认方向

蓝图负责阅读、关系导航、讨论与审核。外部终端通过独立的 WorkflowX 插件访问同一份原文。

## 推荐的职责边界

[原始文档](documents/module.md)保留工程事实与决策依据。[个人画像](../knowledge/module.md)处理可归因于用户的偏好和习惯。[备忘录](../knowledge/memo/module.md)保留用户直接编辑的记录。

## 旧工程知识库退出与共享能力（已确认）

旧工程 Wiki 生成、知识图谱、工程召回与独立知识库 MCP 已退出。个人数据按[迁移策略](../knowledge/personal-profile-plugin-migration.md)导入。

## 设置、工作台与右侧审核的归属

插件各自提供设置与入口，工作台负责呈现。蓝图的[审核服务](review/module.md)产生建议，用户在[维护对话](maintenance/module.md)确认普通文件变更。

## 当前专题与阅读顺序

从[蓝图入口](module.md)查看当前实现，再定位到[外部客户端接入](note-mcp.md)或[个人采集开关](../knowledge/memory-domain-controls.md)。

## Open questions

个人偏好的跨项目复用、自动生效条件与纠正机制见[记忆模型](../knowledge/personal-memory-model.md)。
