---
{
  "schema": "harness-note/2",
  "id": "984f67da-38f0-455e-8903-2b0083c5b533",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-10-08",
  "updated": "2026-12-12T05:29:14.586Z",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/dc1aca7c-408f-406d-add4-ba78d556b662",
  "moduleState": "retired",
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/ipc/checkpoint-handlers.ts","role":"entry"},
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/stores/checkpoint.ts",
      "role": "implementation"
    },
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/shared/ipc/checkpoint.ts","role":"implementation"}
  ]
}
---

# 文件检查点（已退役）

## Responsibility

终端提交、会话关闭和 Agent 文件操作都不再创建持久化文件检查点。旧接口仅为兼容保留，当前产品没有文件还原点列表或恢复入口。

## 当前实现与验证

清理范围由[工作区存储](../../../../src/main/storage/workspace-state.ts)维护。旧版计数、保留上限、恢复与迁移决策已随功能退出，历史版本可按[迁移清单](../../../../docs/migrations/note-domains.json)追溯。

## 退场依据（实施前核实）

### 内置 Agent 文件工具评估

工具保留路径与审批检查、写前版本校验、原子替换和本次调用的差异预览。历史 checkpointId 不提供可撤销承诺。工程 Note 的文件事务另有版本约束。

## Related documents

[原生会话恢复](../records/module.md) · [工作区生命周期](../../workspace/workspace-data-lifecycle-plan.md)

## Design

[兼容处理器](../../../../src/main/ipc/checkpoint-handlers.ts)对列表请求返回空数组，对其他请求明确报告退役，不读取快照内容。旧字段可以出现在历史记录中。会话续接读取原生记录，[回合差异](../../workbench/conversation/terminal-right-island-turn-history.md)使用独立的内存快照。

[工作区迁移](../../workspace/workspace-state-storage.md)只迁移启动配置和日志。切换校验后清理已识别的旧记录、索引和内容块，未知文件和链接保留并报告。普通启动不单独清空旧快照。
