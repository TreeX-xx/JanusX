---
{
  "schema": "harness-note/2",
  "id": "aec8f9af-4c43-4b0b-9292-ac2a8c2aa323",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-12-12",
  "updated": "2026-12-12T05:29:26.364Z",
  "moduleState": "implemented",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/bdd26e4e-8207-4c1f-8ea3-21f450ee7570",
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/runtime-telemetry/coordinator.ts","role":"entry"},
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/runtime-telemetry/usage-ledger.ts",
      "role": "implementation"
    }
  ]
}
---

# 上下文与用量统计

## Responsibility

从引擎原生会话记录提取用量和归属，分别提供当前会话的上下文读数、历史汇总与明细。

## Design

[采集协调器](../../../../src/main/runtime-telemetry/coordinator.ts)组织扫描，[用量账本](../../../../src/main/runtime-telemetry/usage-ledger.ts)保存可聚合的记录。历史来源与[会话发现](../../sessions/records/module.md)共用配置。统计要处理路径重叠、归档副本和会话身份变化，规则见[历史数据位置](requirements/usage-telemetry-single-source.md#历史数据位置)。

Hook 通知不能证明消耗了多少 token。读取不到有效原生数据时保留缺失状态，避免按状态事件重复计费。[采集边界](usage-telemetry-hook-decoupling.md)与[展示口径](requirements/usage-panel-direct-content.md)分别维护数据源和筛选规则。
