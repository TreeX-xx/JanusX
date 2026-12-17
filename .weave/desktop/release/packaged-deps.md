---
id: desktop-release-packaged-deps
role: decision
state: confirmed
inputs:
  - src/main/index.ts
  - src/main/updater/service.ts
  - tests/packaging/marketplace-only.test.mjs
---
# 生产依赖如何进入安装包

按 npm 实际安装层级复制 node_modules，避免打包器重排提升依赖后主进程无法导入。保留 beforeBuild 钩子，按配置处理原生解包与平台资源。用安装包启动验证，不能只测开发服务器。
