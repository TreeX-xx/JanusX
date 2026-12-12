---
{
  "schema": "harness-note/2",
  "id": "914a7e92-7fbd-4424-8fe2-a648bc24d2fd",
  "kind": "decision",
  "lifecycle": "implemented",
  "created": "2026-09-20",
  "class": "testing",
  "tags": ["ci","windows","electron","build-isolation"],
  "updated": "2026-12-12T05:37:21.365Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/d4273f8b-c741-466c-a459-e4e1616a1970"
}
---

# 可复现的验证环境与发布输入

## Problem

已有构建产物、正在运行的 Electron、共享用户目录和本机登录状态都会改变验证结果。Windows 上的目录联接、短路径和被占用文件也会影响打包与清理。

## Decision

### 构建输入

引擎使用[固定归档](ci-sibling-build-order.md)。安装时核对 Electron 运行时，独立插件构建按锁文件准备依赖，避免从开发机上遗留的 node_modules 解析到不同版本。准备命令见[桌面依赖安装](../../../../scripts/install-desktop-runtime.mjs)和[预打包](../../../../scripts/prepare-package.mjs)。Windows 读取引擎目录时另有[目录适配](../../../../scripts/engine-directory-reads.mjs)。

### 构建与运行隔离

开发构建写入 .cache，生产构建写入 out。生产预览仍在运行时可用 `npm run build:check` 输出到 artifacts/build-check，避免覆盖正在由 Electron 按需加载的文件。测试各自准备工作树、应用数据、配置和样例。清理临时目录时先检查目录联接，不能沿链接删除共享依赖。

### 验证范围

[Vitest 配置](../../../../vitest.config.ts)和[测试分组](../../../../tests/helpers/test-suites.ts)分开运行单测、集成和浏览器项目。桌面端使用[独立配置](../../../../tests/playwright/desktop.config.ts)及[隔离夹具](../../../../tests/e2e/fixtures/desktop-test.ts)。签名、安装、便携运行、真实外部 CLI 与模型都需要对应环境的结果。应用构建成功只覆盖生成产物这一步。

## Alternatives considered

共用开发目录启动更快，但会隐藏依赖缺失，运行中的旧进程还可能混用不同构建。按项目隔离验证增加环境准备成本，可以单独定位失败。

## Consequences

更新验证入口时同步检查 [package.json](../../../../package.json)、[手动 CI](../../../../.github/workflows/verify.yml)和[发布工作流](../../../../.github/workflows/release-win.yml)。版本专属的路径、签名、现场重试和测试计数只适用于原构建。

## October 26 delivery checks

当批的蓝图本地签名和安装记录见[插件迁移](../../blueprint/blueprint-official-plugin.md)。完整历史可按[迁移清单](../../../../docs/migrations/note-domains.json)的基线与原路径读取。
