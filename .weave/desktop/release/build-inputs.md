---
id: desktop-release-build-inputs
role: decision
state: confirmed
inputs:
  - scripts/prepare-package.mjs
  - scripts/verify-engine-packages.mjs
  - tests/helpers/test-suites.ts
---
# 固定依赖和验证环境

桌面端使用 vendor/janus-agent 中的固定归档。预打包核对依赖清单、归档摘要和本地安装内容，插件按自身锁文件独立构建。平台验证使用独立配置与临时项目，保留失败日志和重现方式。

更新共享引擎包时，同步桌面和 Blueprint 的依赖及锁文件，保留固定归档中的 SuperAgent 扩展。node-hosts 直接提供 Weave 工具清单、MCP 目录缓存和项目授权检查。桌面端由 official.weave 插件按项目加载，通用 MCP 入口跳过 CLI 配置中名为 weave 的本地 stdio 服务。安装脚本不再改写 MCP 实现。
