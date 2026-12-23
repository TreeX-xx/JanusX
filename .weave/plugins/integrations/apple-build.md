---
id: plugins-integrations-apple-build
state: confirmed
inputs:
  - plugins/build-apple-apps/manifest.json
  - plugins/build-apple-apps/src/tools.ts
  - tests/unit/build-apple-apps.test.ts
---
# Apple 工程构建与模拟器

在 macOS 工作树中识别 Xcode 项目或工作区、方案和可用目标。启动构建前核对所选项目和模拟器。区分缺少工具链、找不到设备与编译失败。
