---
{
  "schema": "harness-note/2",
  "id": "d4273f8b-c741-466c-a459-e4e1616a1970",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-12-12",
  "updated": "2026-12-12T05:32:43.864Z",
  "moduleState": "implemented",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/3a4dc304-70dd-49e4-b46a-ee2fc0fbc83e",
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"electron-builder.yml","role":"entry"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":".github/workflows/verify.yml","role":"implementation"}
  ]
}
---

# 构建、验证与发布

## Responsibility

维护桌面端和共享依赖的构建顺序、平台资源、安装及便携产物、更新和发布前检查。插件包有独立的发布与信任链。

## Design

桌面依赖由 [package.json](../../../../package.json) 和锁文件指定。[固定引擎包](ci-sibling-build-order.md)随仓库分发，[预打包校验](../../../../scripts/verify-engine-packages.mjs)对照清单检查归档及安装内容。完整验证按[手动工作流](../../../../.github/workflows/verify.yml)准备配套的 WorkFlowX 标准和测试样例。

[打包配置](../../../../electron-builder.yml)与各平台脚本决定产物内容。[依赖打包](packaged-hoisted-deps.md)说明运行时闭包，[验证环境](reproducible-verification.md)记录隔离规则，[Windows 更新](app-auto-update-win.md)维护应用更新流程。版本和发布产物按[发布记录](../../../../docs/releases/)核对。
