# 本地开发与验证

先准备 Git、Node.js 和 npm。Node 版本以仓库根目录 [.node-version](../.node-version) 为准，使用随该版本提供的 npm。完整桌面验证以 Windows 为基准；其他平台可运行适用的开发和检查命令，并在 PR 中说明未执行的 Windows 检查。

## 首次准备

JanusX 使用仓库中的引擎包和 Weave 归档。标准验证只需要当前仓库，插件构建与测试均可离线读取锁定的 MCP。

```bash
git clone https://github.com/TreeX-xx/JanusX.git
cd JanusX
git switch dev
npm ci --include=dev
npm run prepackage
npx playwright install chromium
npm run dev
```

外部贡献者可按 [CONTRIBUTING](../CONTRIBUTING.md) 配置 Fork 与上游。JanusX 每个 checkout/worktree 都需要自己的依赖目录；不要复制其他工作树的整个 `node_modules`。仓库 `.npmrc` 的 `install-links=true` 与锁文件中的本地包物化方式配套，无需全局安装 TypeScript。

## 日常开发

`npm run dev` 使用 `%APPDATA%/JanusX-Dev`，与安装版和便携版的应用数据隔离。开发输出在 `.cache`，生产构建在 `out`；运行中的生产预览若仍使用 `out`，请用 `npm run build:check` 输出到 `artifacts/build-check`，避免覆盖它正在读取的文件。

开发页面默认绑定 `127.0.0.1`，启动时由系统分配可用端口，实际地址见终端输出；Electron 自动使用该地址。这样可以避开 Windows Hyper-V/WSL 的保留端口范围。需要固定端口时可设置 `ELECTRON_VITE_PORT`，但该端口必须未被系统保留；`strictPort: false` 只能处理端口占用，不能解决保留端口的 `EACCES`。

更新或重新构建 sibling 后，在 JanusX 运行 `npm run prepackage` 刷新已安装副本；它核对 npm 发布文件清单，不会替你编译 sibling 源码。依赖声明变化时提交相应锁文件，并同步 CI 固定 revision。

## 本地测试蓝图插件

完成首次依赖准备后，在仓库根目录执行：

```bash
npm run dev:blueprint
```

命令在独立配置中构建、签名并安装蓝图与脉络两个插件，初始均为停用。把 `docs/examples/weave/project` 加为项目，在「设置 → 插件 → 已安装」为同一项目授权启用两个插件，从工具箱打开「蓝图 Plus」。可以查看模块依赖、聚焦弱网重连、追溯验收报告，或从需求看板进入原文。阅读、收藏和编辑无需配置模型。编辑会写入所选工作树。

大项目试用可在仓库根目录执行 `node scripts/plugins/blueprint-sample.mjs`，将输出的目录加为项目。脚本每次创建独立副本，完整复制当前工作树的 `.weave/`，保留文档 ID、进度、验收记录和原始资料。原蓝图仍从工具箱的「蓝图」进入，阅读既有 Note 只需启用蓝图插件。

应用数据保存在 `.cache/blueprint-local/profile`，知识库位于其下的 `knowledge`，与日常应用数据分开。设置修改后自动保存，发生并发冲突时保留输入并等待显式重新载入。修改插件代码后，先退出该桌面及启动命令，再重跑；新包在各自的版本号后追加递增的 `-local.N`，数据保留，但需要重新授权启用。本地签名身份和版本产物保存在忽略目录中，正常构建的生产信任配置不变。

只构建不启动时执行 `npm run dev:blueprint -- --prepare-only`。`npm run test:blueprint:local` 在临时配置中验证完整桌面的安装、启用、阅读和桌面退出后的 MCP；`npm run plugins:blueprint:check` 验证仓库外独立构建及同产物的签名载体验证。后者使用确定性模型 fixture，不代表真实供应商审核效果。完整迁移和发布缺口见[官方插件实施记录](../.weave/blueprint/install.md)。

蓝图包现在为单个自包含 `.jxp`，用户在“设置 → 插件 → 已安装 → 导入插件包”中选择文件，再审阅权限、选择项目并启用。描述与签名已嵌入包内，不需要另外选择 JSON 或上传 Release。发布工具仍生成 `.release.json` 供目录工具使用，用户只需 `.jxp`。本地导入不访问目录服务，普通 ZIP 不受支持；主程序仍需预置信任对应签名公钥，并允许蓝图的本机服务。专用测试构建使用独立本地签名；10-26 交付的正常主程序已预置 janusx-blueprint-20261026 公钥及蓝图 native allowlist，可直接导入同批 .jxp，不会因导入包而自动信任新发布者。目录与 Release 尚未上线。

## Weave 协作

从 `.weave/module.md` 进入模块。源码中的 `weave:<id>` 指向同名主题 ID，可用 `weave_get` 按 ID 读取。正文链接使用相对路径。新增知识先按主题检索，更新已有文档时先读完原文并核对预览。进度和验收分别记录，历史勾选不代表当前版本已通过。

Weave 使用 `official.weave` 插件 ID 和 `weave_*` 接口。更新插件后重新连接 MCP，核对 [锁定版本](../plugins/weave/upstream/weave-release.json)。`npm run check:weave` 直接使用经过摘要校验的仓库归档，无需正在运行的桌面或全局服务。

迁移旧插件时，先安装并授权签名的 Weave 插件。宿主确认启动器和工具可用后才切换托管的 Codex、Claude Code 启动项。用户改过的配置和同名冲突会保留，处理冲突后重新启用 Weave。旧会话关闭后，在下次启动时清理旧插件。项目的 `.weave/` 无需搬移。

旧资料可通过 `git show 373a503e:.agents/notes/module.md` 追溯。协议兼容测试仅在隔离项目中生成旧格式文档。本地对话和操作历史不进入 Git。

## 工作区文件归属

源码放在 `src/`、`packages/` 和 `apps/`，自动化放在 `scripts/`，测试与固定 fixture 放在 `tests/`。贡献者说明由 `docs/` 维护，工程知识、需求和验收记录统一在[脉络项目入口](../.weave/module.md)所属的模块下维护；不要把临时报告、截图或手工测试文件放在根目录。

设计原型、调研说明与必要素材统一维护在 `design/`，由 .gitignore 忽略并保留在本机；本机入口为 `design/README.md`。维护源码、离线页面与必要素材放在同一主题目录，验证截图和采集结果写入 `artifacts/design-reviews/`，宣传图导出写入 `artifacts/design-exports/`，历史生成产物按批次归档到 `artifacts/archive/`。原 `_design/` 已合并，不再新建第二套原型目录。

`artifacts/` 收纳验证报告、截图和手工测试素材。桌面安装包、ZIP、解包应用及对应的构建来源、校验和与安装记录统一放在 `release/<版本>/`，使用 `electron-builder.yml` 的默认输出目录；本地测试打包也沿用这一位置。后续版本建立各自的版本目录。已确认可清理的旧构建和旧版备份移入系统废纸篓。

手工测试素材放在 `artifacts/manual-fixtures/`；需要跟随版本的测试样例应由测试引用并放入 `tests/fixtures/`。历史验证证据可归档到 `artifacts/archive/<批次>/`，同时记录原位置与归档位置。保留报告、日志、截图和必要的冻结基线，已结束测试生成的隔离 profile 可以在核实后归档或清理。

Android 源码和 Gradle 配置由 `apps/android-lab/` 维护，构建及验证工具由 `scripts/android-lab/` 维护；Cloudflare Worker、Pages 入口、依赖锁文件、测试及部署说明放在 `scripts/remote-lab/cloudflare/`，应随源码提交以便复现和维护。APK/AAB、构建缓存、日志、`local.properties`、Wrangler 登录状态和签名密钥不进入 Git；安装包按需要单独交付，不与源码混放。

清理前核实路径、Git 跟踪状态、进程引用和工作树登记。`.cache` 可能承载正在运行的开发输出，`.codex-tmp` 可能包含 Git 工作树，`release/*/data` 与 `.janusX` 可能包含真实数据；不能仅凭目录名或忽略规则清空。保留当前 `out`、依赖、Android 工具链及正在使用的安装包。文件归档不是磁盘空间回收。

## 检查命令

| 命令 | 用途 |
| --- | --- |
| `npm run verify` | 完整检查：主题、类型、单测、构建、包边界、打包排除清单、国际化、Notes、lint 和桌面冒烟 |
| `npm run verify:quick` | 已准备环境中的静态检查与快速单测，不构建桌面 |
| `npm run test:unit:fast` | 日常单测；慢集成与真实 Chromium 分组运行 |
| `npm run test:integration` / `npm run test:browser` | 分别运行慢集成和真实浏览器组件测试 |
| `npm run test:related -- <源码路径>` | 按源码导入关系选择相关测试 |
| `npm run test:unit -- --run <测试文件路径>` | 运行指定单元测试 |
| `npm run typecheck` / `npm run lint` | 类型和静态检查 |
| `npm run check:weave` | 用仓库锁定的 Weave MCP 检查主题、资料和源码引用，旧命令 `check:notes` 仍可使用 |
| `npm run test:e2e:island` | Island 浏览器交互检查 |
| `npm run test:e2e:desktop` | 已构建 Electron 的桌面检查，先运行 `npm run build` |
| `npm run verify:local` | 完整检查再加维护者个人技能同步检查，外部贡献者无需运行 |

完整单测入口运行所有测试组，CI 拆分执行 `verify` 的各步骤以便定位故障；插件单测统一执行一次。CI 限制单 worker，本地最多 4 个。测试选取、准备与精简约定见[测试指南](./testing.md)。CI 定义与本地命令应同步维护。PR 中记录实际执行的命令和结果，未运行的检查写明原因。

## 常见环境问题

- dev 提示缺少工具或命令 shim：在当前 checkout 运行 `npm ci --include=dev`。
- Electron 二进制缺失或 macOS 终端启动助手缺少执行权限（例如安装时跳过了脚本）：运行 `npm run postinstall`。
- `@janus-agent/*` 入口缺失或更新未生效：确认 sibling revision 和构建结果，再运行 `npm run prepackage`。
- 测试报告 Chromium 缺失：运行 `npx playwright install chromium`。
- Weave 校验失败时，先用 `npm run check:weave` 核对本地归档和主题引用。

启动前的环境检查只报告问题，不会自动联网安装依赖或修改 sibling。不要在 PR 中提交个人配置、运行数据、构建产物或凭据。
