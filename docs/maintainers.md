# 维护者指南

贡献入口与 PR 内容要求见 [CONTRIBUTING](../CONTRIBUTING.md)，环境准备见[本地开发指南](./development.md)。本页管理审核、晋级和发布。

## 审核与分支保护

`main` 已启用 GitHub 分支保护：所有变更必须通过 PR 合并，管理员也受约束，禁止强推和删除分支。当前未设置强制批准人数或 required status check；`dev` 保持可推送，供维护者同步已集成的 `main`。常规功能与晋级 PR 应记录本地 `verify` 结果并取得至少一名非作者审核者批准，新增实质性修改后重新审核。仓库文件本身不会创建这些保护规则。

审核关注问题是否解决、范围是否清楚、回归测试是否覆盖，以及文档是否与最终行为一致。未运行的本地检查必须在 PR 中明确并记录补验安排。PR 和 push 不自动运行远端验证；需要时由维护者手动触发只读权限的 `verify` 工作流。

作者不能批准自己的 PR。确因紧急修复、CI 基础设施故障或无人可审核而需要审核或检查例外时，必须在 PR 中记录原因、实际完成的检查、未覆盖风险及后续补验安排；不能把自查写成独立审核。例外仅限维护者显式决定，不授予 Agent 默认绕过权限。所有 `main` 变更仍须通过 PR，不能以例外为由直推；常规功能贡献也不直推 `dev`。

## 晋级与同步

1. 维护者确认 `dev` 的当前批次范围清楚，创建 `dev → main` PR，汇总行为变化、关联 Issue 和验证结果。
2. 审核并确认 PR 记录的本地验证通过后，使用 **merge commit** 合并；不要对长期分支使用 squash 或 rebase merge。
3. 将 `main` 同步回 `dev`：

```bash
git fetch origin
git switch dev
git merge --ff-only origin/main
git push origin dev
```

这里 `origin` 指原仓库。快进同步是维护者的分支同步操作，不包含新的功能提交；若 ruleset 禁止该同步推送，走 `main → dev` 的同步 PR。若无法快进，创建同步 PR、解决冲突并重新验证，使用 merge commit 保留历史，禁止强推覆盖开发。功能分支合入 `dev` 通常使用 squash merge。

Issue 合入开发分支后可关闭并注明“已集成，待发布”；Release 说明应链接相关修复。Label、milestone 由维护者按实际计划维护，不应把旧里程碑名称当成永久流程。

## 版本与发布

版本 tag 使用小写 `vX.Y.Z`，与 `package.json` 的版本完全一致；历史大写 `V*` 保留但不再使用。内测 prerelease 使用明确声明的版本，例如 `v1.0.0-beta.1`，包版本同时设为 `1.0.0-beta.1`。

**tag 只标记版本，推送不触发构建或公开发布。** Windows 优先本地构建；`stage:win` 验证已有包并上传到草稿，`publish:win` 核对远端附件后单独公开。OfficeCLI 保持固定版本随包内置。稳定版与 beta 由包版本决定，草稿不进入更新 feed 和下载页。

推荐通过版本 PR 保持审核链：

1. 当前开发批次晋级 `main` 后，从最新 `main` 创建 `release/<版本>` 分支，只修改 `package.json` 和 `package-lock.json` 的版本，创建目标为 `main` 的版本 PR。
2. 审核与本地 `verify` 通过后合并，检出并确认最新 `origin/main` 的版本，再创建指向该提交的 annotated tag 并推送。
3. 在该版本的干净 checkout 中本地构建、上传草稿、补充说明，再单独公开；检查更新清单、Release 类型与下载入口，最后将 `main` 同步回 `dev`。

```bash
# 版本 PR 合并后，在干净且同步的 main 上执行；版本号仅为示例
git fetch origin
git switch main
git merge --ff-only origin/main
git tag -a v0.9.3 -m v0.9.3
git push origin v0.9.3
```

打 tag 前确认它尚不存在、指向预期提交且与包版本相同。不要删除或移动已公开的 tag，也不要覆盖已有 Release。

2026-10-22 维护者曾明确授权将更新下载与标题栏 UI 修复覆盖到 `v0.9.4`，移动 tag 并替换 Windows 附件。旧流程通过 `replace_existing` 隐藏、替换并恢复公开，保留原说明和 Android 附件；这是历史的一次性例外。当前脚本已移除该入口，拒绝修改已公开版本，常规修复使用新版本。已有同版本客户端不会自动再次更新，须手动下载安装包。

2026-10-23 维护者在 Windows 10 启动候选包确认可打开后，明确要求将启动修复同步到本地 `main`，替换远程 `v0.9.4` 标签代码及 Windows 安装包，文件名不含 fix。此例外沿用 `0.9.4` 正式版本，从原 v0.9.4 加启动修复独立构建，保留 Android 附件及此前更新下载修复，不把本地 main 的其他开发改动带入发布，也不据此授权推送本地 main 的其他提交。

现有 `npm run release:tag -- <版本>` 是维护者快捷工具：要求干净、同步的 `main`，检查版本递增与 tag 不存在，再生成版本提交、annotated tag 和未入库的发布说明模板；默认只在本地执行，`--dry-run` 可预览，`--verify` 可先跑检查。它**不会创建版本 PR**；`--push` 会直接推送 `main` 和 tag，与当前 `main` 的强制 PR 保护不兼容；应使用上面的版本 PR 流程，合并后单独打 tag。不要为了执行脚本临时关闭分支保护。

发布说明写明用户可见变化、修复、已知限制与相关 Issue/PR。模板默认写入忽略目录 `release/release-notes-v<版本>.md`，避免生成未跟踪文件影响干净 checkout 校验；自定义路径也应在忽略目录中。上传草稿后通过 `gh release edit <tag> --notes-file <文件>` 或网页更新正文，再运行公开命令。

## 本地打包与失败恢复

`npm run package:win:portable` 用于便携版迭代检查，可追加 `-- --release-dir artifacts/portable-check`。它使用较低压缩级别但保留包边界、依赖排除、体积预算和运行时检查。`npm run package:win` 生成完整 Windows 产物；macOS/Linux 的命令要求相应构建环境，公开支持范围以 Releases 附件为准。

macOS 的 OfficeCLI 按架构准备。Apple Silicon 使用 `npm run officecli:prepare -- --platform darwin --arch arm64`，Intel 使用 `x64`。OfficeCLI 保留原始签名和固定摘要。[OfficeCLI 准备说明](../resources/officecli/README.md)

本机连续更新使用 `npm run package:mac:local -- --arm64`。首次配置时，在登录钥匙串中准备专用代码签名身份，使用非 CA、用途包含代码签名的证书。将公钥证书以 PEM 格式存到 `~/Library/Application Support/JanusX Local Signing/identity.pem`，私钥留在钥匙串中。无需修改系统信任。证书丢失、过期或缺少对应密钥时打包会停止。构建日志中的 `identityName=-` 是 electron-builder 调用自定义签名脚本的占位值，脚本使用该证书的指纹签名并核验成品。

在本机运行 `JANUSX_TEST_LOCAL_SIGNING=1 node --test tests/packaging/macos-local-signing.test.mjs` 验证两个测试版本的签名兼容性。首次切换签名身份后需重新授权，安装后还需验证 Codex Live 能显示指定窗口。后续更新请保留同一把密钥和同一张证书。

一次性临时测试用 `npm run package:mac:adhoc -- --arm64`，请勿用它覆盖长期使用的本机包。使用开发者证书发布时运行 `npm run package:mac -- --arm64`。各入口在生成 ZIP 和 DMG 前核对应用标识、应用及嵌套代码的签名。

安装后，在已登录的 Mac 桌面运行 `node tests/packaging/macos-notification-smoke.mjs /Applications/JanusX.app` 验证系统通知。首次出现 macOS 授权提示时选择「允许」。测试以通知中心返回本次通知的唯一 ID 为成功条件，结束后移除该条测试通知。

本地发布须准备已构建的固定 sibling、内置 OfficeCLI 和 GitHub CLI 登录，并使用与远端 tag 指向相同提交的干净 checkout。先完成版本提交，再构建；准备步骤若改变锁文件或打包清单，应将变化纳入版本提交并重新构建，不能忽略输入变化。

```bash
npm run package:win:stage
# 检查草稿并填写说明，tag 仅为示例
gh release edit v0.9.5 --notes-file release/release-notes-v0.9.5.md
npm run publish:win
```

正式发布推荐 `package:win:stage`：构建完整候选后，由 stage 执行一次运行检查和更新清单校验，再上传四个 Windows 附件到草稿。只生成本地候选时使用 `package:win`，它也执行运行检查；之后单独执行 `stage:win` 仍会首次验证，不能复用前一命令未保存的收据。上传失败只重跑 `stage:win`，不要重跑打包入口。旧的 `package:win:publish` 已移除。

`publish:win` 不编译、不启动应用、不上传文件，只核对草稿的四个远端附件与本地候选逐字节身份一致，再公开。它仍需保留同一候选目录及匹配版本的干净 checkout；不能切到新版本后发布旧目录。两个命令都支持 `-- --release-dir <目录>`，公开前不能清理候选文件或修改安装包。

草稿上传可重复执行：同名同内容附件跳过，缺件续传；同名不同内容、错误 tag、错误 prerelease 状态或已公开版本均拒绝。首次成功运行检查后，在候选目录保存 staging-runtime.json；相同源码提交、Node／平台、检查脚本、四个发布附件及 win-unpacked 全部文件摘要一致时，续传复用检查结果。任一输入变化即重新检查。收据是本地缓存，不是签名证明。远端提供 SHA256 时核对摘要，否则下载该附件核对。首次上传产生的草稿保持私有，只有独立公开命令改变可见性。

上传失败时保留本地候选和草稿，重跑 `stage:win` 续传，不需要重编译；公开失败时修复网络后重跑 `publish:win`。内容不同的残留附件需要维护者在仍未公开的草稿中核对并处理，脚本不会自动覆盖。禁止直接跳过完整性检查公开半成品。

`release-win` 只接受手动 `workflow_dispatch`，指定已有 `release_tag` 后构建和验证，上传保留 14 天的 Actions 附件，不创建或公开 Release。任务只有只读仓库权限，没有发布 token；同 tag 构建串行。附件含安装包、便携包、清单、blockmap 和 `win-unpacked`，下载解压后可在匹配 tag 的本地 checkout 中检查，并通过 `--release-dir` 上传草稿。手动构建在打包后使用触发 revision 的外部检查工具，不修改不可变应用 tag。平台构建失败不会影响已保存的本地 Windows 候选。

### 官方插件独立发版

插件源码在 JanusX 的 `plugins/` 目录维护。每个插件有独立版本，签名 `.jxp` 放在插件仓库的 Releases，桌面端从 JanusX 的签名目录发现兼容版本。[插件 Release 仓库](https://github.com/TreeX-xx/JanusX-Plugins/releases)

1. 递增目标插件的 `manifest.json`、`package.json` 和已有 lock 文件中的版本，在 `release.json` 声明验收过的宿主版本和平台。审核后合入 `main`。
2. 在 JanusX Actions 运行 **Release one official plugin**，选择 `package`，输入插件目录名。下载签名后的单个 `.jxp`。
3. 在插件仓库创建公开 Release，标签用 `<插件>-v<版本>`，并上传这一个 `.jxp`。例如圆桌 `0.2.1` 使用 `roundtable-v0.2.1` 和 `official.roundtable-0.2.1.jxp`。已发布版本的附件按原字节保留。
4. 对同一个插件选择 `catalog` 再运行工作流。它从公开下载地址验签和核对包内容，再将该条目合入现有目录并触发 Pages 构建。独立发布与每日续签串行更新目录。目录操作失败时可在该插件仍为相同源码版本时重试。

目标桌面尚未公开时，可先将兼容版本的签名包上传到插件仓库的预发布 Release。将插件源码、固定构建提交和已验收的文件摘要合入 main，运行 **Sign reviewed plugin candidates**。从 Actions 下载签名包，按插件和版本分别上传并回读验签。当前市场目录在兼容桌面版公开后再更新。[候选版本记录](../.weave/plugins/weave.md)

旧桌面 Release 上的自包含签名包在插件仓库按原字节归档。新桌面优先读取归档地址，找不到同版本附件时使用签名目录记录的原地址。较早的桌面版本按签名目录里的地址下载。新签名包的下载地址直接指向插件仓库。

### macOS 官方插件打包

在已安装依赖的 Mac 上运行 `npm run plugins:package:mac`，为官方插件生成独立的 `.jxp`、对应的 `.release.json` 和隔离测试宿主使用的 `trust.json`。每次输出到 `artifacts/plugins/macos/test-*`，可追加 `-- <输出根目录>`。Build Apple Apps 仅声明 `darwin-arm64`。正式宿主使用预置的发布公钥。

本地开发入口为 `npm run dev:feishu`、`npm run dev:feishu-docs` 和 `npm run dev:build-apple-apps`。它们在独立 profile 中加载测试签名包。Apple Silicon 上可用 `node scripts/plugins/check-feishu-docs-apple-desktop.mjs <测试包目录>` 验证后两个插件的桌面安装、项目入口、摘要预览和 Swift 构建。模拟器预览另需安装 iOS 运行时。

从 0.9.13 起，桌面构建只包含插件宿主和官方市场公钥。设计插件独立构建、签名和发布，最低宿主版本为 0.9.13。Mac、Windows 和 Linux 打包均检查最终产物，`.jxp` 和 `bundled-plugins` 会使构建失败。

正式签名前递增已发行插件各自的 manifest、package 和 lock 版本，并更新 release.json 的下载地址与平台，设置 `JANUSX_PLUGIN_KEY_ID` 与 `JANUSX_PLUGIN_SIGNING_KEY`，运行 `npm run plugins:package:mac -- --release-tag <新版本标签>`。正式包保留原平台声明，并默认加入构建机 Node.js 的 Mac 架构。可用 `--arch arm64` 或 `--arch x64` 指定已验收的目标，两种架构都验收后可传入两次。命令只生成本地文件，附件上传和目录签名另走正式发布流程。

从 `main` 手动运行 `release-plugins.yml`，输入已合入 `main` 的版本 tag。为已有桌面版本补发插件时，先通过 PR 将插件版本及指向该 tag 的 `release.json` 合入 `main`。任务检出桌面 tag，只应用触发提交中审核过的插件版本和宿主兼容范围。版本可递增，兼容范围可收窄。插件程序、权限、平台和签名公钥均取自桌面 tag。

任务对照现有签名目录检查版本，在 Apple Silicon runner 上生成正式插件包与新目录。维护者先将 .jxp 上传至该 tag 的 Release，确认附件可下载后再把同批 index.json 发布到 gh-pages 的 plugins 目录。

macOS 先行发布时，可将该 Release 保持为公开稳定版，同时保留上一 Windows 版的 Latest 标记。后补 Windows 包时，在 Windows 从同一 tag 构建，执行 `npm run package:win` 和 `node scripts/publish-win.mjs --check`。将安装版、便携版、安装版 blockmap 和 latest.yml 作为新附件上传到已公开的同版 Release，核对远端摘要后再标记 Latest。已有 Mac 和插件附件保留原文件。

## 工作流维护

本地验证和 CI 使用 `vendor/janus-agent/` 与 `plugins/weave/upstream/` 的锁定归档。更新脉络时由 `sync-weave.yml` 核对上游 GitHub 仓库、稳定标签、提交和压缩包摘要。预发布版本只用于开发验证。正式发布须确认目标桌面内置信任 `official.weave`。修改 `package.json` 的 `verify` 检查链时，同步 `verify.yml` 的拆分步骤。

`verify` 仅保留手动触发入口和完整检查，PR 与分支 push 均不自动运行。日常合并依据本地验证记录；远端验证用于维护者主动选择的补验。GitHub 实际保护设置见本页的审核与分支保护约定。统一构建输入、正式构建收据和更多平台属于[后续设计](../.weave/desktop/release/release-gates.md)，当前 tag 对齐检查不等于已经证明开发机二进制的完整构建来源。
