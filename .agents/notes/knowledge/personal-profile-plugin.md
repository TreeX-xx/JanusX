---
{
  "schema": "harness-note/2",
  "id": "a9db8978-8241-408f-afa2-50f28a5f8c60",
  "kind": "decision",
  "lifecycle": "accepted",
  "created": "2026-11-30",
  "updated": "2026-12-03T02:10:06Z",
  "class": "architecture",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/c1c04881-a2fb-430f-bc26-528027d0e5cf",
  "tags": ["persona", "personal-memory", "plugins"],
  "relations": [
    {"type": "related-to", "target": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/ec7c6199-3c36-49b4-9b41-d06c3e11e724"}
  ]
}
---

# 个人画像的插件化与后续重构

## Problem

旧版通过实验开关隐藏画像入口。关掉后，桌面启动仍会恢复处理队列、扫描旧观察记录，并启动维护定时器。希望只让使用画像的人下载并承担这部分工作。[插件化交付与启动实测](personal-profile-plugin-migration.md)

## Decision

个人画像由官方插件中心按需分发。用户自行下载、审阅权限并启用。工作台、右栏记忆审核和个人设置随插件提供。个人画像列在发现页的「工作与协作」，也可展开「插件使用指南」从封面进入详情。[精选入口](../../../src/renderer/src/components/plugins/PluginCatalogFeature.tsx)

先完成分发与运行边界，再优化记忆采集、提取、存储和召回的内部架构，以及画像展示、审核、纠正与遗忘的交互。未来的终端覆盖和采集范围单独设计。[后续工作台与采集方向](personal-memory-workspace.md)

## Alternatives considered

内置延迟加载也能推迟初始化。独立包另外支持按需下载、显式授权、停用卸载和独立更新，代价是启用后多一个常驻服务进程，并需维护宿主兼容范围和私有数据迁移。

## Consequences

2026-11-30 已在隔离桌面从顶部精选完成安装和启用，旧用户的资料迁移及停用后的进程退出已验证。正式上架随兼容宿主和签名目录发布。整机内存收益以同机多次采样为准。[交付证据与版本](personal-profile-plugin-migration.md)
