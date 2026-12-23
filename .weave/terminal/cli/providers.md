---
id: terminal-cli-providers
role: decision
state: confirmed
inputs:
  - tests/e2e/desktop-harness-runtime.spec.ts
---
# 共享模型通道与引擎绑定

llm-config.json v3 用 providers 保存通道，用 bindings 保存各引擎选择。修改通道时按目标引擎能力生成各自的配置，保留独立绑定与未管理字段，避免把某个引擎的协议假设套到其他工具。
