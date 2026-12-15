---
{
  "schema": "harness-note/2",
  "id": "908d675a-aec9-4791-8c8b-05f1e4c923ca",
  "kind": "decision",
  "lifecycle": "implemented",
  "created": "2026-10-04",
  "class": "architecture",
  "tags": ["memory","knowledge","persona","settings","verification"],
  "updated": "2026-12-12T05:37:21.365Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/c1c04881-a2fb-430f-bc26-528027d0e5cf"
}
---

# 个人记忆的采集、推断与召回开关

## Problem

只隐藏入口不能阻止后台捕获和重试。自动采集、工程习惯推断与对话召回需要各自的开关。

## Decision

[领域策略](../../../src/main/knowledge/memory-domain-policy.ts)将个人能力与画像状态绑定。自动采集检查 captureConversations，工程习惯检查 inferEngineeringHabits，聊天召回检查 useInChat。用户明确要求记住某件事和自动采集是不同路径。工程事实处理保持关闭。

### 习惯采集接入边界（已明确，待收敛）

[采集控制](../../../src/main/knowledge/memory-domain-controls.ts)在捕获、排队、候选和召回阶段检查策略。工程习惯只接收可归因于用户的陈述。停用时等待已进入的操作结束，阻止后续采集和恢复。终端状态与通知继续按各自规则工作。

## Alternatives considered

只在界面隐藏按钮会让既有队列继续执行。把所有功能合成一个开关又无法让用户保留手动记忆而关闭自动捕获。

## Consequences

关闭采集不会自动删除已有数据。纠正、遗忘和插件数据重置分别处理。

## Verification

插件安装和旧库兼容见[个人画像拆分记录](personal-profile-plugin-migration.md)，终端接入见[启动隔离](../terminal/cli/terminal-hook-launch-isolation.md#verification)。
