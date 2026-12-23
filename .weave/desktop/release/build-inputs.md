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
