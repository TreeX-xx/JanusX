---
id: blueprint-install
state: confirmed
inputs:
  - scripts/plugins/blueprint-dev.mjs
  - tests/e2e/blueprint-plugin.spec.ts
---
# 蓝图 Plus 安装与诊断

在 JanusX 启用蓝图和脉络，从工具箱打开蓝图 Plus。宿主用当前工作树启动脉络 MCP。没有可用内容时，依次检查插件启用状态、版本、工作树、授权与索引诊断。索引错误不能通过初始化覆盖。

## 开发与验证

开发桌面使用 npm run dev:blueprint。独立包验证运行 npm run plugins:blueprint:check，完整桌面运行 npm run test:blueprint:local。只测试本地签名构建时保留正式目录的信任配置，发布和升级单独验收。
