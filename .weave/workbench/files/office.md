---
id: workbench-files-office
role: decision
state: confirmed
inputs:
  - src/shared/officecli-release.json
  - scripts/officecli-resources.mjs
---
# OfficeCLI 随应用分平台打包

以 src/shared/officecli-release.json 指定各平台和架构的版本、文件名与 SHA-256。构建前校验原始资源，下载不完整或摘要不符时停止打包。运行时从应用资源目录解析可执行文件。
