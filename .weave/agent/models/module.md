---
id: agent-models
role: module
state: confirmed
inputs:
  - packages/llm-core/src/index.ts
  - src/main/llm/ModelCatalogService.ts
---
# 模型目录与连接

提供 Janus 模型目录、供应商配置和各引擎的模型选择。

## 模型选择如何生效
<!-- weave: architecture id=structure -->

llm-core 解析供应商、协议和模型限制。通道保存连接配置，使用方选择绑定。外部 CLI 的原生登录、可用模型和连接投影分别判断。
