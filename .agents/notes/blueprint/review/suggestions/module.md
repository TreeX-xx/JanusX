---
{
  "schema": "harness-note/2",
  "id": "9a1a80ef-5f36-474a-905b-c12a902f9b2f",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-10-10",
  "updated": "2026-12-12T05:29:14.586Z",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/768c96a0-e69a-483d-a908-9d701ceaf66c",
  "moduleState": "implemented",
  "codeRefs": [
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "plugins/blueprint/src/main/blueprint/suggestions/service.ts",
      "role": "entry"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "plugins/blueprint/src/main/blueprint/suggestions/sources.ts",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "plugins/blueprint/src/main/blueprint/suggestions/store.ts",
      "role": "implementation"
    }
  ]
}
---

# 审核建议与来源有效性

## Responsibility

管理每篇 Note 当前的审核报告和建议，负责发布、处理、失效与清理。生成模型由审核服务调用，建议服务只处理已有结果。

## Design

[来源核对](../../../../../plugins/blueprint/src/main/blueprint/suggestions/sources.ts)按项目、工作树、分支、Note UUID 和输入版本判定报告是否仍适用。[建议服务](../../../../../plugins/blueprint/src/main/blueprint/suggestions/service.ts)统一处理状态变更，[存储层](../../../../../plugins/blueprint/src/main/blueprint/suggestions/store.ts)负责持久化与并发写入。

改名或移动保留身份。正文、元数据或引用依据变化时重新核对有效性。只有确认目标已删除才清理对应报告和建议，解析失败、短暂不可用或原子保存过程不能当作删除。关闭自动审核不影响清理。

### 修复后的整批替换

授权修复写入后，旧集合退出当前结果并记录待复审的版本。完整复审按新版原文整批发布，零项可以表示通过。失败或覆盖不足仍需复审。普通复审未完成时保留原有过期提示，已写入修复的目标不能重新启用旧集合。JEV 评分只补充匹配报告的注记，不能恢复已处理意见。

## 当前实现与验证

[建议测试](../../../../../tests/unit/blueprint-suggestions.test.ts)覆盖版本变化、删除和处理冲突。[多进程用例](../../../../../tests/unit/blueprint-suggestions-process.test.ts)检查并发清理与重新打开后的状态。

## Acceptance criteria

- [x] AC-1: 新建、修改、移动、删除、恢复、来源失效及分支切换使用统一规则，蓝图原生接口与 UI 共用状态规则。
- [x] AC-2: 确认删除目标后自动清理其建议、报告与专属派生内容；关闭自动审核或缺少模型不阻止清理，不保留建议历史。
- [x] AC-3: 改名、原子保存、解析失败和工作区不可用不误删；其他活跃上下文及引用被删来源的其他目标正确保留。
- [x] AC-4: 处理、删除、恢复和并发发布的旧请求不能复活条目；部分处理和失败不会误清理其余建议。
- [x] AC-5: 蓝图原生审核读取和清理已保存建议，桌面重开后状态一致。外部工程工具访问原始 Note，参见[接入决定](../../note-mcp.md)。

## Related documents

[审核服务](../module.md) · [定向修复](../../navigation/note-updates-and-suggestion-navigation.md#建议定向修复) · [外部工程文档接入](../../note-mcp.md)
