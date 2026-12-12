---
{
  "schema": "harness-note/2",
  "id": "f013beaa-bff7-4656-b086-d4816608f905",
  "kind": "decision",
  "lifecycle": "archived",
  "created": "2026-09-30",
  "class": "feature",
  "tags": ["blueprint","janus-chat","terminal","dispatch","maintenance","ux"],
  "updated": "2026-12-12T05:34:14.308Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/a09981f4-1a94-42ce-9255-2e1127cfa37b",
  "disposition": {"reason":"旧桌面执行、蓝图原型和第一版接入方案已由工作树内的官方插件与 harness-note/2 接替。保留历史设计理由和既有验收条款。"}
}
---

# 蓝图早期动作栏与讨论入口

## Problem

旧画布同时提供维护、终端和执行操作，选中节点后的实际目标容易混淆。

## Decision

旧方案将定位与执行拆开，画布只负责浏览，维护在对话中发起。当前入口由[插件导航](../navigation/module.md)和[维护模块](module.md)维护。

## Alternatives considered

让多个入口各自保留目标会造成焦点与实际范围不一致。

## Consequences

原宿主派发面板已退出。当前范围按实际工作树与请求绑定，阅读和关注变化不授予写入权限。

## Verification

早期布局验收不能代替插件载体验证。当前入口见[插件交付记录](../blueprint-official-plugin.md)。
