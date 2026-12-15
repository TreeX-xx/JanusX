---
{
  "schema": "harness-note/2",
  "id": "c0a75c6a-5d06-4088-b7ed-9ecdd835b3d3",
  "kind": "requirement",
  "lifecycle": "accepted",
  "created": "2026-09-26",
  "class": "architecture",
  "tags": ["memory","knowledge","parent","governance"],
  "updated": "2026-12-12T05:36:03.201Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/c1c04881-a2fb-430f-bc26-528027d0e5cf"
}
---
# 记忆与知识演进专题

## Expected behavior

汇集个人记忆、工程知识隔离和模型提供方的演进需求及阶段决策。当前系统职责与代码入口由 [记忆与知识模块](../module.md)声明；本专题保留 MVP、M1–M4 与后续改造的独立状态，阶段链不表示运行时调用。

## Scope

[个人画像](../module.md)提供采集、候选审核、纠正、遗忘与召回。历史阶段依次涉及[个人数据](../user-memory-m1.md)、[召回](../user-recall-m2.md)、[记忆工具](../user-memory-tools-m3.md)和[画像呈现](../user-memory-surface-m4.md)。阶段间的 parent 记录设计沿革，实际归属以模块声明为准。

[工程 Wiki](../../blueprint/documents/module.md)直接读取原始 Note。旧 Laya 模型、生成式工程 Wiki 与图谱的验收仅见[历史需求](unified-memory-laya-primary.md)和[交付 Task](../tasks/knowledge-review-status-audit-plan.md)。

## Acceptance criteria

保留 2026-09-26 整理验收及原勾选，仅说明当时的组织目标；以下未勾选项不自动成为新方向的待办，也不据此升级后续模型需求。

- [x] AC-1: M1–M4 先后链 parent 闭合，总纲可达任意一片。
- [ ] AC-2: 分离提案仍为 proposed，首片仍为 implemented，不混生命周期。
- [ ] AC-3: queue 管线保持地基地位，不被上层扩展替代引用。
