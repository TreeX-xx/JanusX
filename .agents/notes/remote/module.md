---
{
  "schema": "harness-note/2",
  "id": "b653bb34-279f-45db-92d1-313d1c6bcdf5",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-09-26",
  "class": "architecture",
  "tags": ["remote","hosted"],
  "relations": [],
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/b2e7f160-2d77-4cc4-8828-b9cf3e5d931a",
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/companion/gateway.ts","role":"entry"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/remote/mobile-host.ts","role":"implementation"},
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/remote-notifications/dispatcher.ts",
      "role": "implementation"
    },
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"plugins/feishu/manifest.json","role":"implementation"}
  ],
  "updated": "2026-12-12T05:29:14.586Z",
  "moduleState": "partial"
}
---

# 远程会话与设备授权

## Responsibility

让获准的移动设备或飞书用户操作开发电脑上的会话。主机持有进程，按设备、工作区和终端绑定限制操作。

## Design

[移动工作台](mobile/module.md)通过限时邀请、设备审批和会话协议建立连接。电脑上的终端可以在手机断线后继续运行。信令用于连接协商，具体网络限制见[配对设计](mobile/android-pairing-handshake.md)。

[飞书插件](../../../plugins/feishu/manifest.json)可只接收通知，也可启用私聊控制。[会话网关](../../../src/main/companion/gateway.ts)核对调用者、终端和动作令牌。实际租户验证范围见[飞书会话控制](requirements/feishu-session-control.md)。发布飞书文档使用[独立工具](../plugins/integrations/feishu-docs.md)。

[团队成员与组织](host-owned-organization.md)仍属独立探索。开发机连接 WSL／SSH 目标由[工作区运行时](../workspace/module.md)管理。GitHub 与 GitLab 操作归[仓库协作](../plugins/repository/module.md)。

## Acceptance criteria

以下保留 2026-09-26 文档组织验收；数量是历史快照，勾选不证明团队路线全部交付。

- [x] AC-1: 本域 10 篇直接子全部携带有效 parent。
- [ ] AC-2: gateway 与 launch 上下篇关系保留，不合并草案与落地。
