---
{
  "schema": "harness-note/2",
  "id": "d1f83417-29c0-4856-aa3e-d7c76af32020",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-12-12",
  "updated": "2026-12-12T05:40:16.813Z",
  "moduleState": "implemented",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/95ec5f71-33e3-4f71-aa05-d3e725c33b10",
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"packages/llm-core/src/index.ts","role":"entry"},
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/llm/ModelCatalogService.ts",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/llm/configuration-service.ts",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/llm/connection-projector.ts",
      "role": "implementation"
    }
  ]
}
---

# 模型目录、通道与连接

## Responsibility

提供 Janus 模型目录、供应商配置和各引擎的模型选择。外部 CLI 的原生登录与连接投影分开管理。

## Design

[llm-core](../../../../packages/llm-core/src/index.ts)提供模型注册表与供应商适配。[目录服务](../../../../src/main/llm/ModelCatalogService.ts)解析模型能力和限制，[配置服务](../../../../src/main/llm/configuration-service.ts)按使用方读取通道与绑定。修改通道时要核对所选引擎支持的协议和模型。

[连接投影](../../../../src/main/llm/connection-projector.ts)把所需设置交给外部引擎。原生登录优先路径见[登录探测](native-login-first.md)。[模型目录](model-registry.md)与[通道选择](../../terminal/terminal-provider-collections.md)分别维护模型元数据和实际连接。
