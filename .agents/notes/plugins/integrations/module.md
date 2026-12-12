---
{
  "schema": "harness-note/2",
  "id": "1967a4a6-263d-4993-8bb0-80994e05ef9a",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-12-12",
  "updated": "2026-12-12T05:29:26.364Z",
  "moduleState": "implemented",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/922468ab-c0ff-48ba-bade-81041368ef9d",
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"plugins/figma/manifest.json","role":"entry"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/terminal/codex-figma.ts","role":"implementation"}
  ]
}
---

# 外部服务与开发工具

## Responsibility

维护可选开发工具如何接入本机环境和外部服务。每个包单独声明能力、运行依赖和授权范围。

## Design

[Docker](docker-management-entry.md)使用所选容器环境。[CPA](service-integrations.md)区分本地托管进程与外部实例。[Build Apple Apps](build-apple-apps.md)读取工作树内的 Xcode 工程和可用模拟器。[飞书文档](feishu-docs.md)从提交生成可编辑摘要，用户预览后再发布。飞书私聊操作终端另走[远程会话网关](../../remote/remote-control.md)。

[Figma 清单](../../../../plugins/figma/manifest.json)定义插件入口，终端侧桥接见 [Codex 适配](../../../../src/main/terminal/codex-figma.ts)。各工具能否实际运行还取决于本机依赖、登录和当前项目权限。通用安装与能力校验由[插件平台](../module.md)负责。
