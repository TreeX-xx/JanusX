---
{
  "schema": "harness-note/2",
  "id": "b135f70a-0e7f-47e0-a8c2-968085edc472",
  "kind": "note",
  "lifecycle": "accepted",
  "created": "2026-10-08",
  "updated": "2026-12-12T05:32:43.864Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/f12d99b4-c116-48dc-96d9-e3ac74ae41cd",
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"scripts/verify-note-corpus.mjs","role":"entry"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"scripts/note-relocations.mjs","role":"implementation"}
  ]
}
---

# Note 归属、移动与历史证据

## 当前结构

以[项目入口](../module.md)为根。每个独立职责目录只有一个 module.md。子模块的 parent 指向最近的父模块，其他文档的 module 指向最近的所属模块。requirements、ideas、tasks 和 history 只用于分组。历史 parent、正文提及和关联关系都不改变目录归属。

按谁维护行为来决定归属。例如工作树的创建和选择由[工作区](../workspace/module.md)管理，历史恢复由[会话](../sessions/module.md)管理。安装和权限规则归[插件平台](../plugins/module.md)，圆桌与 SuperAgent 的运行规则归[Agent](../agent/module.md)。

## 迁移与证据边界

[本次迁移清单](../../../docs/migrations/note-domains.json)记录原路径、UUID、创建日期、源哈希与移动目标。被吸收的文档另列保留主题和原因。旧文按清单的 baseline 和 source 在 Git 中读取，运行时从原始 Note 重建索引。

移动同一主题时保留 UUID、created、验收编号和执行契约，改正目录、直接归属及相对链接，同步代码注释中的反向引用。归档保留仍需解释的旧设计或验收证据。已取消且无独立用途的内容，在处理引用后并入对应主题。

## 原职责迁移验证（2026-10-08）

[初次职责划分](../../../docs/migrations/note-responsibilities.json)承接[原始格式迁移](../../../docs/migrations/note-v2.json)。历史报告中的规模和保护文件数量仅对当时的基线有效。

## 后续结构维护（2026-10-15）

[个人记忆归属](../../../docs/migrations/note-knowledge-reorientation.json)与[蓝图规划调整](../../../docs/migrations/note-blueprint-planning.json)保留中间路径。

## 合并瘦身整理（2026-10-21）

[早期合并清单](../../../docs/migrations/note-consolidation.json)中的保留文档可能继续移动或被吸收。[迁移校验](../../../scripts/verify-note-corpus.mjs)沿路径与吸收链逐次核对身份，最终必须落到仍存在的原文。
