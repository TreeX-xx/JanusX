---
{
  "schema": "harness-note/2",
  "id": "c1c04881-a2fb-430f-bc26-528027d0e5cf",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-10-03",
  "class": "architecture",
  "tags": ["memory","knowledge"],
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/b2e7f160-2d77-4cc4-8828-b9cf3e5d931a",
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"plugins/personal-profile/src/service.ts","role":"entry"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/personal-profile/port.ts","role":"implementation"},
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/knowledge/memory-domain-controls.ts",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/knowledge/processing-queue.ts",
      "role": "implementation"
    }
  ],
  "relations": [],
  "updated": "2026-12-12T05:29:14.586Z",
  "moduleState": "partial"
}
---

# 个人记忆与备忘录

## Responsibility

个人画像插件维护经授权采集的来源、候选事实、习惯和会话召回。备忘录由宿主独立保存。工程文档与代码审核归蓝图。

## Design

[画像服务](../../../plugins/personal-profile/src/service.ts)初始化插件私有存储，复用[处理队列](../../../src/main/knowledge/processing-queue.ts)和个人记忆服务。宿主通过[画像端口](../../../src/main/personal-profile/port.ts)请求采集和召回。工程对话中的用户陈述只有在相应采集开关允许时才进入个人习惯证据。

用户可查看来源、确认候选、纠正或遗忘。旧库按[迁移约定](personal-profile-plugin-migration.md)导入允许的个人数据。原工程 Wiki 生成、知识图谱、独立知识库 MCP 和 Laya 运行时已退出，当前工程知识以[原始 Note](../blueprint/documents/module.md)为准。

[备忘录](memo/module.md)由用户选择文稿与星节点。手动编辑与对话工具共用修订检查，内容不会因切换画像插件而改变归属。

## Related documents

[采集控制](memory-domain-controls.md)与[插件边界](personal-profile-plugin.md)说明现行行为。[个人记忆模型](personal-memory-model.md)、[工作台设计](personal-memory-workspace.md)和[保留策略](personal-memory-storage.md)是后续方案。旧验收依据见[记忆演进专题](requirements/memory-knowledge.md)。

## Acceptance criteria

- [x] AC-1: 队列与个人召回职责可定位到当前代码，工程专用生成和检索入口已退出。
- [x] AC-2: 当前能力、后置个人建设与未验收项分别说明，不以旧模型实验替代新审核验收。
