---
id: agent-models-registry
role: decision
state: confirmed
inputs:
  - tests/e2e/model-catalog.spec.ts
---
# 模型目录与 OpenRouter 同步

本地注册表保存能力、上下文上限及供应商映射。同步更新模型元数据，连接与实际可用权限仍由用户配置决定。远端目录失败时保留可用目录，对缺失上限保留未知值。
