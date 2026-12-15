---
{
  "schema": "harness-note/2",
  "id": "6e9c114d-2b74-40b4-9dbf-a24163328e61",
  "kind": "decision",
  "lifecycle": "implemented",
  "created": "2026-10-04",
  "class": "architecture",
  "tags": ["memory","persona","right-dock","ui"],
  "updated": "2026-12-12T05:37:21.365Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/c1c04881-a2fb-430f-bc26-528027d0e5cf"
}
---

# 个人画像入口与来源查看

## Problem

个人记忆需要同时提供快速查看和完整来源核对。旧工程知识和个人信息共用入口时，用户难以判断当前处理的是哪一类数据。

## Decision

[个人画像插件](../../../plugins/personal-profile/manifest.json)提供工作台、侧栏和设置视图。[视图实现](../../../plugins/personal-profile/src/view.tsx)通过原生接口读取用户概览、候选与来源。工程文档和审核结果由[蓝图](../blueprint/module.md)展示。

## Alternatives considered

把来源全文塞进窄侧栏会影响阅读。入口间复用同一份个人数据可以保留一致的纠正和撤回结果。

## Consequences

启用插件和开启会话采集是独立操作。调用限制见[个人记忆控制](memory-domain-controls.md)。

## Verification

插件的安装、旧库导入和生命周期验证见[拆分记录](personal-profile-plugin-migration.md)。
