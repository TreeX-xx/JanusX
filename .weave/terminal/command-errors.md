---
id: terminal-command-errors
role: decision
state: confirmed
inputs:
  - scripts/prepare-package.mjs
  - tests/unit/prepare-package.test.ts
---
# 命令失败后的诊断与打包

壳层向上游传递退出信息、错误输出和失败原因，沿用执行内核的错误处理约定。发布时检查实际打入应用的依赖与源码版本一致，避免本地修复只在开发环境生效。
