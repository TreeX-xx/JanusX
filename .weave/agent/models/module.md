---
id: agent-models
role: module
state: confirmed
inputs:
  - packages/llm-core/src/index.ts
  - src/main/llm/ModelCatalogService.ts
  - src/renderer/src/components/ComposerOptions.tsx
  - src/renderer/src/components/useModelPicker.ts
  - tests/e2e/opencode-model-picker.spec.ts
---
# 模型目录与连接

提供 Janus 模型目录、供应商配置和各引擎的模型选择。

## 模型选择如何生效
<!-- weave: architecture id=structure -->

llm-core 解析供应商、协议和模型限制。通道保存连接配置，使用方选择绑定。外部 CLI 的原生登录、可用模型和连接投影分别判断。

## 会话中的模型菜单

Janus、原生会话与侧边会话共用模型菜单。多供应商时，宽窗左栏列出供应商和模型数量，窄窗改用顶部筛选。输入多个关键词可以按任意顺序匹配供应商、模型名和 ID。单个供应商有至少六个模型且包含多个系列时，菜单按可识别的模型 ID 前缀分组。搜索会包含折叠项，方向键只遍历当前显示的模型。

收藏和最近八次不同的模型选择按引擎保存在本机。Janus 用供应商和模型 ID 的组合识别条目，OpenCode 保留含供应商的原生 ID。菜单只显示当前目录可用的条目。收藏和筛选不会切换连接，侧边会话的选择仅应用于该侧边会话。
