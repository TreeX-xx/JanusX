---
id: desktop-release-packaged-deps
role: decision
state: confirmed
inputs:
  - package.json
  - electron-builder.yml
  - electron.vite.config.ts
  - scripts/runtime-dependencies.cjs
  - scripts/sync-packaging-exclusions.mjs
  - scripts/bundled-licenses.ts
  - scripts/electron-before-pack.cjs
  - scripts/check-package-boundary.mjs
  - scripts/check-packaged-plugins.cjs
  - scripts/check-packaged-runtime.mjs
  - src/main/index.ts
  - src/main/updater/service.ts
  - tests/packaging/marketplace-only.test.mjs
  - tests/unit/package-boundary.test.ts
  - tests/unit/runtime-dependencies.test.ts
---
# 生产依赖如何进入安装包

桌面端收集 out/main、out/preload、out/renderer、设计预览客户端和许可文件。保留 beforeBuild 钩子，按 npm 实际安装层级复制需要的依赖，避免打包器重排提升依赖后主进程无法导入。原生终端按目标系统和架构保留运行文件，OfficeCLI 仍作为平台资源随包交付。

## 如何更新依赖清单

主进程运行时直接加载的包在 dependencies 中声明，包含动态加载的 execa、chrome-devtools-mcp、ai 和 ai-chat。渲染端依赖由 Vite 编译，编译产物保留第三方许可。仅对已内联的工作区入口和代理模块、AI SDK 未使用的界面适配器等跳过相应依赖路径。其他消费者仍需的包按各自解析位置保留。

修改依赖后运行 npm run exclusions:sync 同步 electron-builder.yml，运行 npm run exclusions:check 检查漂移。构建后用 npm run check:package-boundary 核对主进程和预加载产物的外部引用。打包后检查 ASAR 中的依赖路径、额外文件和目标架构。将产物移出仓库，用独立配置验证启动、模型、终端和动态加载入口，防止开发环境补齐缺失依赖。

## Windows 安装包的 ASAR 偏移与图标

0.9.13 的一次 Windows 构建中，71 个 ASAR 条目的声明长度各比实际内容多 4,096 字节，导致根清单与主入口的偏移错误。构建时在计算摘要的同一条输入流上统计字节数，生成安装包前逐项核对归档内文件的长度与 SHA-256。升级 @electron/asar 时重新检查写入逻辑，复测文件元数据比实际数据多一个块的情况。

同一构建机上的 NSIS 无法直接读取工作区图标。安装版和便携版构建都将原始 ICO 字节写到可读的临时文件，再交给 NSIS。完整故障记录可追溯到提交 `b34a6bd4` 的 `.agents/notes/desktop/release/packaged-hoisted-deps.md`。
