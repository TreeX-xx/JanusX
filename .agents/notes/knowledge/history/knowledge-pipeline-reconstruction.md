---
{
  "schema": "harness-note/2",
  "id": "c459c727-7311-4ba9-b35e-2ec6ef0f1779",
  "kind": "idea",
  "lifecycle": "archived",
  "created": "2026-10-07",
  "class": "architecture",
  "tags": ["knowledge","automation","extraction","review","jev","settings","testing"],
  "updated": "2026-12-12T05:48:37.985Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/c1c04881-a2fb-430f-bc26-528027d0e5cf",
  "disposition": {"reason":"用户暂缓原流水线细节，转向评估独立知识库退出、个人画像保留与蓝图审核；保留原方案和验证依据供历史查阅。"}
}
---

# 原工程知识库的自动采集与审核方案（已归档）

## Intent

早期方案尝试从会话自动提炼项目知识。当前工程结论随项目写入 [Note 与蓝图](../../blueprint/product-direction.md)，[个人画像](../module.md)负责跨项目偏好。本文只解释当时为何调整方向。

## Background

恢复原生会话后，同一会话可能产生多轮输入、分段输出和迟到的完成信号。只按最后一次写入时间提取，容易重读旧内容、遗漏改口或把推测当作确认结果。相同项目的多个工作树也需要区分来源。

### 前置机制逐项讨论与确认顺序

当时先核验来源身份、增量范围和完成信号，再讨论批量提取、审核及卡片展示。首轮范围和样本见 [P0 范围](knowledge-p0-spec.md)与[验证记录](knowledge-p0-validation.md)。

## Idea

原设计把观察、候选和已审核条目分开，候选保留来源及可复查的原句，冲突交给审核。它还设想从多次会话整理模块 Wiki。后续工程知识改由项目维护，每个主题用稳定 ID 标识，文档跟随工作树。个人偏好采用单独的存储和纠错流程。

## Alternatives considered

逐轮采集反馈快，但会反复处理长任务的中间状态。批量整理可以减少重复调用，却会推迟可见结果，还需要处理断点、重复和跨会话冲突。这些取舍解释了原方案的复杂度。

## Open questions

原有提取阈值、自动批准与数据清理计划已随该设计归档。本文不授权清理用户数据，也没有启动待执行的迁移。原始记录可在 Git `fed506c40eb46dbf8d7180ceb7c336448481341e:.agents/notes/knowledge/history/knowledge-pipeline-reconstruction.md` 逐项复核。
