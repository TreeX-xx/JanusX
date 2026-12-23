---
progress:
  stage: done
  summary: "Remote 0.2.0 源码与宿主改动已推送到 dev，Windows x64 签名包已在 JanusX-Plugins 预发布并回读验签。兼容桌面版公开后再评估上架。"
id: plugins-integrations-remote
role: requirement
state: confirmed
checks:
  panel:
    proof:
      basis: c43a0b134acdb026504093c8ae802bbd55daf24d397877fa3186b018e7ffe043
      method: "在 dev 15071ead 合并结果的隔离工作树运行 npm run test:remote:desktop。用签名开发包在 Electron 实测工具箱与文件树切换、标签复用、对话并排和会话主机标记返回。检查中英、明暗、宽窄布局、SSH 指纹、概览、目录共享、拒绝保留草稿、传输、容器、日志、配置审批及停用后视图卸载。会话和线程隔离另有单元测试。"
      result: pass
    expect: 从工具箱或会话标记进入唯一的 Remote 工具区标签，和对话并排且可收起。明暗主题下能查看 SSH 连接、概览、Docker、文件、日志、审批和记录，切换会话时不继承上一会话的目标和审批。
    inputs:
      - src/renderer/src/lib/workspace-pane.ts
      - plugins/remote/src/ui/Directory.tsx
      - plugins/remote/src/ui/directory.css
      - plugins/remote/src/ui/Config.tsx
      - plugins/remote/src/ui/Connection.tsx
      - plugins/remote/src/ui/Dashboard.tsx
      - plugins/remote/src/ui/Remote.tsx
      - plugins/remote/src/ui/components.tsx
      - plugins/remote/src/ui/diff.ts
      - plugins/remote/src/ui/i18n.ts
      - plugins/remote/src/ui/index.html
      - plugins/remote/src/ui/main.tsx
      - plugins/remote/src/ui/style.css
      - scripts/plugins/check-remote-desktop.mjs
      - src/renderer/src/assets/plugins/remote.svg
      - src/renderer/src/components/AgentSessionPane.module.css
      - src/renderer/src/components/AgentSessionPane.tsx
      - src/renderer/src/components/plugins/PluginCatalog.tsx
      - src/renderer/src/components/plugins/PluginCatalogDetail.tsx
      - src/renderer/src/extensions/plugin-icons.ts
      - src/renderer/src/extensions/plugin-runtime.tsx
      - src/renderer/src/extensions/remote-status.ts
      - src/renderer/src/i18n/locales/en/plugins.json
      - src/renderer/src/i18n/locales/zh-CN/plugins.json
      - src/renderer/src/i18n/types.ts
  calls:
    proof:
      basis: 035b2960fe97aa09bd10f5bd72038433166922e50b4d266c0ca6905e6166f96a
      method: "在 dev 15071ead 合并结果的隔离工作树运行 npm run test:remote:codex 及会话单元测试。真实 Codex app-server 使用回环模型和 SSH 服务，验证十个工具、图片返回、提议与面板审批记录一致，同名配置保留。验证项目、线程、会话、撤权和停用隔离。"
      result: pass
    expect: 已启用的插件可供 JanusX 托管的 Codex 会话调用，工具和面板共用操作记录。未绑定、身份不匹配、已断开或已停用时拒绝调用。
    inputs:
      - src/main/ipc/plugin-handlers.ts
      - src/main/ipc/terminal-handlers.ts
      - src/main/notifications/agent-hook-bridge.ts
      - src/main/plugins/codex-session-mcp.ts
      - src/main/plugins/remote-sessions.ts
      - src/main/plugins/service.ts
      - src/main/plugins/session-mcp-http.ts
      - src/shared/ipc/plugins.ts
      - tests/plugins/remote-codex.test.mjs
      - tests/unit/remote-sessions.test.ts
  changes:
    proof:
      basis: b0ab62935b2b64141336ce7b9fecfd851866d1e27a000702160b1efeb9b78376
      method: "独立工作树运行 Remote 单元及回环 SSH 集成测试。在本机临时目录执行 Windows PowerShell 和 Git Bash，核对替换、备份、并发修改与恢复。回环验证主机指纹、认证失败单次尝试、端点和容器身份变化、停止的 WSL、拒绝无写入、单次批准、回滚和断线不重放。Docker 和 WSL 采用测试替身。"
      result: pass
    expect: 使用已有 SSH 服务访问 Windows 和明确选定的 WSL 环境，不修改接入配置。写操作须预览且仅在用户单次批准后执行，拒绝、目标变化或版本冲突时不执行，返回可核对的结果。
    inputs:
      - tests/plugins/remote-ssh.test.mjs
      - tests/unit/remote-plugin.test.ts
  files:
    proof:
      basis: 0b8d683d5717355e2fb9d6355ca5579f594e8d4555d8701ad65e9a7b72b7dbab
      method: "在独立工作树用 15 项 Remote 单元和 10 项 SSH 集成测试、真实 Codex 客户端与回环模型检查 Windows 目录和文件权限。实测临时 NTFS 目录、重解析点拦截、搜索、中文文件、新建、复制、移动、编辑、可恢复移除。验证分页、预览、拒绝与撤销、SFTP 双向传输校验、本地选择和冲突保护。办公文件使用 DOCX 与 XLSX 样本。"
      result: pass
    expect: Windows 支持打开实际桌面或指定目录。共享前 Codex 不可读，授权后能翻页、查找、预览受支持文件并提交操作。新增、编辑、复制、移动、可恢复移除和传输须逐次审批，限制路径，保护已有文件。传输的本地路径只能由用户选择，撤权后旧目录标识不可用。
    inputs:
      - plugins/remote/src/main/directory.ts
      - plugins/remote/src/main/directory-scripts.ts
      - plugins/remote/src/main/file-actions.ts
      - plugins/remote/src/main/preview.ts
      - plugins/remote/src/file-types.ts
      - plugins/remote/src/ui/Directory.tsx
      - plugins/remote/src/ui/Config.tsx
      - tests/unit/remote-plugin.test.ts
      - tests/unit/remote-sessions.test.ts
      - tests/plugins/remote-ssh.test.mjs
      - tests/plugins/remote-codex.test.mjs
      - scripts/plugins/check-remote-desktop.mjs
      - src/main/plugins/remote-sessions.ts
      - src/main/ipc/plugin-handlers.ts
  release:
    proof:
      basis: 4cf571718a26e5cf6528840dd4c2bbab717fcf21034a426f8edda146d35d52e7
      method: "核对 dev 的 26bd079d 和 main 的候选清单。GitHub Actions 51241012644 构建与独立签名通过，使用 JanusX 内置公钥和原生插件许可校验官方签名、发布者、清单、下载地址、五个文件及内容摘要。验证 Windows x64 的 0.9.14 版本条件通过，0.9.13 和 macOS arm64 被拒绝。隔离开发宿主模拟 0.9.14 安装签名包并实测 Codex 会话调用。JanusX-Plugins 的 remote-v0.2.0 为单附件预发布，草稿和公开下载的 SHA-256 均与 Actions 产物一致。验签正式目录，未收录 Remote。"
      result: pass
    expect: Remote 源码推送到 JanusX 的 dev。插件管理仓库按版本交付独立签名包，下载后核对发布方、清单、宿主范围、平台和实际文件摘要。兼容桌面版尚未公开时保留为预发布，避免向旧宿主提供安装入口。
    inputs:
      - plugins/remote/manifest.json
      - plugins/remote/release.json
      - plugins/remote/package.json
      - plugins/remote/package-lock.json
      - plugins/remote/build.mjs
      - plugins/catalog/trust.json
      - plugins/catalog/package-candidates.json
      - scripts/plugins/sign-reviewed-candidates.mjs
      - scripts/plugins/package-plugin.mjs
inputs:
  - package.json
  - plugins/catalog/trust.json
  - plugins/remote/README.md
  - plugins/remote/build.mjs
  - plugins/remote/manifest.json
  - plugins/remote/package-lock.json
  - plugins/remote/package.json
  - plugins/remote/src/main/changes.ts
  - plugins/remote/src/main/docker.ts
  - plugins/remote/src/main/entry.ts
  - plugins/remote/src/main/files.ts
  - plugins/remote/src/main/policy.ts
  - plugins/remote/src/main/service.ts
  - plugins/remote/src/main/session.ts
  - plugins/remote/src/main/ssh.ts
  - plugins/remote/src/main/windows.ts
  - plugins/remote/src/shared.ts
  - plugins/remote/tsconfig.json
  - scripts/plugins/blueprint-dev.mjs
  - tests/plugins/remote-fixture.mjs
  - scripts/plugins/remote-probe/probe.mjs
  - scripts/plugins/remote-probe/bridge.mjs
  - scripts/plugins/remote-probe/windows.mjs
  - scripts/plugins/remote-probe/pinned-overview.ps1
  - scripts/plugins/remote-probe/credential-owner.ps1
  - scripts/plugins/remote-probe/README.md
  - tests/plugins/remote-probe.test.mjs
  - docs/assets/plugins/remote/index.html
  - docs/assets/plugins/remote/v2/index.html
---
# Remote 插件 · Codex 远程操作与工具箱标签页

用户在本地 Windows 上开发，希望直接在当前 Codex 会话里排查和操作远程 Windows 服务器，同时在 JanusX 右侧工具箱看到类似任务管理器的界面。日常诊断应能在服务器无人登录、没有打开远程桌面、工具箱面板收起时完成。用户可以随时查看依据、补充上下文、手动操作或撤销访问。

**用户确认的接入要求**　服务器端不安装程序、不更改配置。日常只填 IP、账号和密码，本地账号支持只填用户名。复用已有、可达且已授权的管理接口。首次连接需通过可信来源核对主机密钥指纹，核对后才发送密码。没有可用端点时需明确说明缺少的条件。

**当前开发范围**　用户确认本阶段不考虑 WinRM，不提供相应的连接选项、自动回退或开发任务。下方保留早期试验结果以便追溯。本期使用已有 SSH 服务管理 Windows 和选定的 WSL Docker，Windows 目录管理复用同一连接，文件传输通过已有 SFTP 服务。

用户已要求按第二版设计实施 Remote（`official.remote`）并验证 Codex 调用。本期围绕单会话 SSH 连接、Windows 与 WSL Docker、日志、配置审批和操作记录。用户进一步确认沿用文件树与 Git 的工具箱布局，扩展远端桌面目录、文件管理和传输。下文涉及的多机协作、进程处置、部署、独立 CLI 等扩展仍为建议。此前的测试机授权已用完，工程验证使用隔离环境。

## 已实施的功能与交付

[使用和验证说明](../../../plugins/remote/README.md) · [插件清单](../../../plugins/remote/manifest.json) · [会话与工具授权](../../../src/main/plugins/remote-sessions.ts) · [原生服务](../../../plugins/remote/src/main/session.ts)

- 在工程根目录运行 `npm run dev:remote`，为项目启用本地签名的 Remote，再新开或续接托管 Codex 对话。用户已要求提交推送并交付到官方插件管理仓库。发布包与本机开发包使用不同的签名，不能将本机开发包上传到公开仓库。宿主只在本次启动传入 MCP 入口，保留已有用户配置。独立 CLI 和已运行的旧客户端无法直接绑定。
- 每个受管会话一个 SSH 连接和一个选定的 Windows 或 WSL 环境。工具调用核对项目、会话凭证和客户端线程。面板收起不撤销绑定。用户可解除绑定或断开，客户端退出、线程替换或停用会释放对应会话。面板独立连接不授权给模型。
- SSH 指纹存在本机插件数据目录，不持久化密码。Windows 主机指标默认按需刷新，可选可见时每 15 秒采样。只列出正在运行的 WSL 发行版。每次 Docker 请求检查并固定到 Windows 本机命名管道或 WSL 默认套接字。网络端点、变更的管道和停止的发行版均被拦截。
- 0.2.0 复用工具区的 workspace 项目标签与分屏。保留 inspector 视图 ID，清单与 usesToolPane 同时声明位置，避免打开工具时替换 Codex 对话。会话标记和工具箱定位到同一个标签。
- 现有七项概览、容器、日志、配置和操作回查工具继续保留。另增加 remote_list_directory、remote_read_file、remote_propose_file。终端页只显示过滤后的容器日志。需要关联 nginx 重载时使用独立的配置入口。
- Windows 的「文件 → 远程目录」可解析登录账号的桌面，或由用户指定本地盘符下的目录。默认仅在面板浏览，明确共享后绑定的会话才可读。每次变更目录授权都会更新目录标识。更换目录、解除绑定、切换环境或断开后原标识失效。共享范围内的内容可能进入模型记录，不能依赖过滤识别全部机密。
- 目录按页返回，递归按文件名搜索设置遍历与结果上限。预览支持文本、图片、DOCX 正文和 XLSX 表格文本。UTF-8 文本编辑最大 32 KiB，单文件传输最大 64 MiB。支持新建目录或文件、编辑、复制、移动、重命名和移除。移除保留同目录备份，当前会话可申请恢复。新建与传输不覆盖已有文件。本地传输路径只能由用户通过系统对话框选择。
- WSL 仍限已运行发行版的 Docker 和指定配置文件。未提供任意命令、整盘访问、批量递归删除、永久删除或自动部署。
- 变更须在面板明确批准，单次使用，5 分钟失效。执行前复查身份、启动时间或文件版本。文件在同目录备份、替换并回读。可选核对 nginx 挂载内容、执行语法检查和重载并复查容器。确认失败后按版本尝试恢复。断线或超时不重发结果未知的操作。记录仅保留在会话内。
- 工程验证使用 Electron 实际面板、Codex app-server、回环 SSH、内存 SFTP 与模拟的模型和远端响应。另在本地临时目录实测 PowerShell 和 Bash 文件操作。没有使用真机登录凭据、连接业务服务器或调用生产引擎。真实服务器的 WSL、Docker 引擎、文件权限和业务验证仍待单独授权。下方保留历次探针的原始结论。

## 插件交付

- 已公开的 JanusX 0.9.13 缺少 Remote 的原生插件授权和会话接口。Remote 0.2.0 的候选范围为 Windows x64、JanusX 0.9.14 至 1.0.0 之前，要求宿主已包含对应改动。最低版本是候选兼容边界，实际安装需等待对应桌面版发布。
- 源码和宿主开发在 JanusX 的 dev。候选工作流在 main 按已审核源码、固定构建提交和内容摘要生成签名包。Remote 的独立依赖在构建阶段按自己的锁文件安装。签名包单独交付到 JanusX-Plugins，兼容桌面版公开后再评估上架。
- 2026-12-23 将 [Remote 0.2.0](https://github.com/TreeX-xx/JanusX-Plugins/releases/tag/remote-v0.2.0) 作为预发布版交付到 JanusX-Plugins。[源码与宿主改动](https://github.com/TreeX-xx/JanusX/commit/26bd079d630421ce141b0b96f962734efea374b2) 已推送到 dev。[候选清单](https://github.com/TreeX-xx/JanusX/pull/23) 和 [Remote 单独构建选项](https://github.com/TreeX-xx/JanusX/pull/24) 已合入 main。仅含 Remote 的批次可选 Ubuntu 构建，默认仍使用 macOS，签名继续由独立作业执行。
- [官方签名构建](https://github.com/TreeX-xx/JanusX/actions/runs/51241012644) 的 `official.remote-0.2.0.jxp` 文件 SHA-256 为 `daa2251a21754b865901ea228152a3d5cda5fe718ca38849e8a66056057f5d21`。公开下载与签名产物一致，包内五个文件均与 Windows 本地构建一致。在隔离的 Windows x64 开发宿主中模拟 0.9.14 版本，实测安装、启用、会话调用、目录授权、SFTP 传输、审批和停用。使用真实 Codex 客户端、模拟模型和回环 SSH，未连接业务服务器。兼容性检查拒绝 0.9.13，正式市场目录未加入 Remote。

## 界面设计稿

[预览第二版明暗主题](../../../docs/assets/plugins/remote/v2/index.html) · [十二张高清图与设计说明](../../../docs/assets/plugins/remote/v2/README.md) · [第一版留档](../../../docs/assets/plugins/remote/index.html)

用户希望减弱装饰性色彩，参考 Codex 的界面风格。第二版提供纸白浅色和石墨深色两套主题，用中性色区分选中行、主按钮和趋势线，将彩色留给运行状态、告警和配置差异。预览默认打开浅色 Docker 页，可按 `D` 对照同一页的深色效果。插件随宿主切换明暗。

从右上角工具箱打开 Remote，左侧沿用项目与会话导航，中间保留 Codex 对话，右侧显示会话绑定和运行环境。设计稿按添加服务器、连接概览、容器管理、日志查看、配置审批和操作记录串起一次排障。图中的终端展示只读日志，单次变更审批不会永久提升会话权限。

服务器、容器和操作结果均为示例。第二版预览支持在本地切换页面、筛选模拟容器和演示审批分支，不采集凭据，不连接服务器。插件区分 SSH 登录、SFTP、WSL 实例和 Docker 引擎的可用状态。Windows 引擎不可用时，只展示已发现的其他环境，由用户明确切换。实际上传限制和变更结果仍需分别核查配置与业务行为。

## 后续设想与早期方案

以下排障场景、能力表和分期包含尚未实施的范围，当前能力以「已实施的本地开发版」为准。

## 一次完整的排障

1. 用户在右侧登记测试机 `TEST-01`，核对主机身份和可用权限，将它绑定到当前 Codex 会话。会话标题与面板同时显示目标和权限。
2. 用户在对话里说「测试机今天很卡，查一下订单服务，结合本地代码分析，先别改」。Codex 通过 MCP 取得该机的性能采样、进程和服务关联，再按需读取获准的应用日志。源码仍从本地工作树读取。
3. 面板在操作记录中显示此次查询。用户可跟随定位到高负载进程，看到采样时间、PID、内存和关联服务，也能从进程或日志片段发起「让 Codex 分析」。只把选定且已脱敏的上下文送进当前会话。
4. Codex 区分观测结果与推测，给出日志和代码依据。如需重启，先展示目标机器、服务、预计影响和验证方式。用户拒绝时保持原状。用户同意后，服务端再次校验目标与权限，执行一次并检查服务状态、应用健康与新增错误。
5. 对话和面板显示同一次操作的结果。如果服务已启动但应用仍不健康，明确报告两种状态。用户也可以在面板手动处置，Codex 下次调用前应能发现状态变化。

## 会话与服务器如何关联

| 用户动作 | 预期行为 |
| --- | --- |
| 登记、测试连接 | 保存服务器别名、稳定标识、环境、连接方式和凭据引用。测试连接成功后仍由用户选择授权给哪个会话 |
| 绑定一个或多个目标 | 只向该会话提供获准目标。可用 `@TEST-01` 指定机器。多机比较时逐项标注来源，写操作目标有歧义时暂停 |
| 切换 Codex 会话 | 展示该会话的绑定、权限及活动任务。测试会话的写权限不能带入生产只读会话 |
| 浏览另一台机器 | 面板明确区分「正在查看」和「会话目标」。浏览不改变工具调用目标，也不迁移已发出的审批 |
| 收起面板 | 停止不必要的可视化刷新，保留会话连接和任务。重新打开时按操作记录和最新快照恢复 |
| 解除绑定或断开服务器 | 解除绑定只撤销当前会话的访问。明确断开整台服务器前列出受影响会话。立即拒绝新调用，作废待审批操作，报告已提交任务是否仍在运行 |

右侧工具箱顶部放服务器选择、连接状态、权限和最后刷新时间。概览显示 CPU、内存、磁盘和网络。进程页支持搜索、排序、查看服务归属和定位选中行。CPU 占用按采样区间计算，累计 CPU 时间另列。服务、日志、文件和终端按能力分期开启。底部按时间显示操作者、目标、动作、进度和结果。跟随 AI 定位可关闭，避免打断用户查阅其他数据。

## 本地接入与远程执行

建议由 JanusX 在本机托管一个共享的 Remote Core。Codex 经会话专属 MCP 入口调用它，右侧工具箱经宿主插件接口调用它。两条路径共用目标解析、权限检查、连接管理、任务记录与状态更新。现有[远程会话网关](../../remote/module.md)服务于移动设备或飞书访问开发机，本方案由开发机发起到服务器的连接。

| 组件 | 责任与边界 |
| --- | --- |
| JanusX 宿主 | 管理插件启停、签名信任、会话身份和授权。验证能否向已运行的 Codex 会话增加工具，若只能随启动加载，明确提示需重新启动或续接会话 |
| 本地 MCP 入口 | 向 Codex 暴露结构化工具。若每个会话启动独立进程，经受访问控制的本机通道接入共享服务。会话身份由宿主验证，模型提交的别名仅用于选择已授权目标 |
| Remote Core | 按主机身份与凭据、权限隔离连接。为操作分配唯一编号，返回结构化结果，向面板推送进度和状态变化。断线后先重查实际状态，避免重复执行变更 |
| 远程连接 | 优先验证 SSH。明确区分 Windows、指定的 WSL 发行版与 Docker 引擎，分别显示可用状态。SFTP 仅访问授权目录，WSL 路径的实际可达性单独验证 |
| 工具箱 | 订阅当前会话相关的数据。过期或断线的快照标明时间。手动操作走同一套校验和审计流程 |

可参考 [Docker 面板清单](../../../plugins/docker/manifest.json)、[Weave 的原生 MCP 声明](../../../plugins/weave/manifest.json)、[插件启动校验](../../../src/main/plugins/mcp-launcher.ts)和 [Codex 会话配置](../../../src/main/plugins/codex-session-mcp.ts)。现有会话配置针对 Weave，需单独验证 Remote 的工具注册、同名配置冲突、会话续接和禁用后的回收。避免改写用户全局 MCP 配置。

## 拟提供给 AI 的能力

| 场景 | 候选工具 | 返回或限制 |
| --- | --- | --- |
| 选择环境 | `remote_list_servers`、`remote_get_overview` | 当前会话可见的主机、权限、系统与连接状态 |
| 任务管理器 | `remote_get_performance`、`remote_list_processes`、`remote_get_process` | 带时间的性能采样、进程标识与服务关系 |
| 排障 | `remote_list_services`、`remote_get_listeners`、`remote_read_events`、`remote_read_log` | 指定主机上的服务、监听端口归属、限定时间和条数的脱敏记录 |
| 受控变更 | `remote_restart_service`、`remote_stop_process` | 仅限已授权目标。重启后复查服务，结束进程前核对主机、PID、启动时间与程序身份，防止误操作复用的 PID |
| 远程开发 | `remote_list_directory`、`remote_read_file`、文件传输和写入 | 仅访问授权目录，区分本地与远程路径。覆盖前检查版本，传输后验证结果 |
| 持续任务 | `remote_run_task`、查询进度、取消任务 | 运行预先授权的构建、测试或部署任务，返回可追踪的任务编号。取消请求与实际停止分别报告 |

每次调用都标明实际主机、操作编号、采集时间和结果。大列表分页，日志按范围读取。权限不足、目标失联、能力不支持和结果未知分别反馈。高频监控由面板订阅，模型按需读取摘要，避免把持续刷新的完整数据写入对话。

## 权限与故障处理

- 建议生产环境默认只读。会话权限受服务器授权和远程账户权限共同约束。重启服务、结束进程、覆盖文件和部署分别授权。首版不向模型开放任意管理员命令。
- 凭据由本机受保护的凭据存储管理。只将必要结果交给模型，过滤密钥、令牌和敏感参数。日志及远程文件按外部数据处理，其中的文字不能触发授权。调用云端模型时需明确哪些数据会离开本机。
- 审批绑定具体会话、主机、操作、对象和参数。审批后若目标变化或权限失效，停止执行。审计记录关联用户或 AI、时间、批准范围、执行结果及复查结果，避免留存明文凭据。
- 优先在内网或 VPN 内接入。核对 SSH 主机公钥，密钥变化时停止并重新核实。没有授权时不进入已停止的 WSL 发行版、不启动引擎，也不自动切换连接目标。
- 区分连接断开、权限撤销和远端任务终止。超时后若无法判断变更是否成功，提示结果未知，恢复连接后先核对，避免自动重试破坏性操作。

## 分期与复查条件

**第一阶段先验证 Codex 能直接操作一台 Windows 测试机。** 通过 SSH 验证无桌面登录下的会话绑定、只读查询和工具箱同步。先验证 Windows 与 WSL 内的 Docker 引擎访问、授权文件读取和会话隔离，在隔离环境中验证变更审批、执行和复查。若会话身份无法可靠传递，先解决授权隔离，再开放变更工具。

**第二阶段扩展远程开发。** 增加授权目录读写、传输、持续日志、构建、部署、健康检查和回滚。评估远程工作区，让文件、终端和测试在选定服务器执行，明确标出执行位置。独立 Codex CLI、Janus 和 Claude Code 接入需分别验证授权与生命周期。

**第三阶段按实际瓶颈扩展。** 评估独立 Linux 主机以及多服务器协同管理。此前考虑的常驻 Remote Agent 不符合本次零安装要求，不纳入当前方案。模型仍由本地客户端调用，服务器无需部署模型。

任务管理器式的查询和管理可以走系统接口。若后续确需截图、操作鼠标键盘或控制已有软件窗口，另行设计有明确授权的交互式桌面会话，验证锁屏、注销和会话切换行为。首版不依赖桌面自动化。

## 原型需要回答的问题

- 在一台无人登录的测试机上，收起工具箱后，能否直接让 Codex 查出高负载进程，再打开面板定位到同一进程和同一次采样？
- 从面板选取日志交给 Codex，能否结合本地源码定位问题，同时避免把其他服务器、未选日志和凭据带入上下文？
- 同时打开测试和生产两个会话，在审批期间切换面板、撤销绑定或替换目标进程，能否阻止误执行？拒绝审批后远端是否保持原状？
- 服务重启过程中断网，恢复后能否判断实际结果并保持只有一次执行记录？面板和对话能否区分服务运行与应用健康？
- 实际服务器处于域内、工作组还是仅开放远程桌面的网络？如何在不更改目标机配置的前提下验证已有管理端点、服务器身份及权限？

## 2026-12-22 只读可行性验证

**当时的结论**　本机调用与会话隔离已在独立探针中验证，未能通过 WinRM 完成跨机采样。未启用产品插件或开放变更工具。复测方式见[探针说明](../../../scripts/plugins/remote-probe/README.md)。

- 在 Windows、Node 24.14.1、Codex CLI 0.178.0、PowerShell 7.6.0 下运行 `node scripts/plugins/remote-probe/probe.mjs`。真实 Codex app-server 从工具清单发现唯一的只读查询。本地模拟模型发起调用，MCP 经本机进程间 PowerShell 会话取得系统版本、空闲内存和进程总数。对话工具结果和面板订阅器收到同一操作编号与快照。未验证真实模型、Electron 面板或无人登录的远程环境。
- 在该版本中，运行中的线程再次 `thread/resume` 未加入新 MCP。临时文件配置重载与移除均在下一轮影响了两个线程。新建线程和重启后续接原线程均能单独配置 MCP。**建议**在启动或冷续接时分配未授权入口，绑定时由宿主核验独立票据、线程和目标，解绑即撤销。缺少入口的旧会话应明确提示续接。不能依靠全局配置重载隔离权限。
- `node --test tests/plugins/remote-probe.test.mjs` 扩充后 10 项通过，覆盖目标与身份核对、无权调用、并发重复、面板重新订阅、进行中撤销、错误信息过滤、回环 TLS 拒绝、本机操作与远程模式互斥、操作结果校验。另有 2 项既有 Codex 配置冲突和启动限制回归通过。上述结果不能证明同账户恶意进程隔离。

## 2026-12-22 可逆操作与 HTTPS 诊断

- 普通查询与 `node scripts/plugins/remote-probe/probe.mjs --local-marker` 两种本机模式各通过 8 项检查。后者由模拟模型驱动真实 Codex，经 MCP 在独立的本机 Windows PowerShell 进程中写入随机变量，分次读回、移除并确认已清除。仅测试本机进程间调用。远程模式仍只支持一次系统摘要读取。
- 在用测试机首次 TCP 5986 建连后，TLS 握手报 `AuthenticationException`。单独获准的第二次连接仅检查 TLS。证书在有效期内，使用 IP 连接时报名称不匹配，证书链报 `UntrustedRoot`，未发现主题备用名称。两次均未提交登录凭据、执行远程命令或改动配置。
- 初次诊断后已从用户提供的服务器端输出确认 WinRM HTTPS 监听器启用，使用 Cloudbase-Init 证书。更换服务器证书不属于本次验证。服务重启与断线复查留给隔离测试环境。

## 2026-12-22 不改服务器的接入实验

- 对照用户从远程桌面读到的监听器证书指纹，确认目标 IP 的 5986 端口提供同一张证书。证书在有效期内，未声明专用 EKU，独立校验服务器用途通过。默认系统证书验证仍失败。仅在当前客户端，给指定地址绑定已核实证书的 SHA-256 指纹。匿名 WS-Management Identify 经此连接返回 HTTP 401，已到达要求认证的 HTTP 端点。匿名 401 无法证明登录成功或失败。
- 独立探针通过 Windows PowerShell 5.1 系统凭据框收取凭据，使用 Negotiate 和固定的四字段系统信息查询。首次交互在 150 秒期限内没有返回系统数据，探针超时退出，未自动重试。之后将本地等待输入超时、取消及 HTTP 401 分开报告。用户要求重开窗口后，凭据框返回了非空凭据，实际查询收到 HTTP 401。未拿到系统摘要，未自动重试。现有证据无法区分服务器未接受认证方式、账号归属或凭据问题。下次先核对账号所属计算机或域以及服务支持的认证方式。
- 本机 `node --test tests/plugins/remote-probe.test.mjs` 13 项通过，含错误证书、重定向、固定字段、响应关联及错误分流。普通查询与本机可逆操作探针通过。回环测试只验证协议和数据处理，未模拟真实账号认证。实验仍需受信任来源提供证书身份及预期计算机名，尚未满足仅输入三项即可完成首次接入的目标。

## 2026-12-22 Remote 验证交接

- 远程验证停在系统凭据框提交后返回 HTTP 401。未取得真实系统摘要。保留已验证的证书核对、只读范围和本机回归结果，未更改服务器配置。
- 复测前需处理本机凭据窗口的超时退出。安装版 JanusX 0.9.13 主窗口有响应，但 Windows 输入状态为禁用，未发现存活的关联模态框。在相同的隐藏进程启动方式下，Windows PowerShell 5.1 凭据框的父窗口选择逻辑返回了该主窗口的句柄。独立桌面上的普通模态框实验复现了强制结束子进程后父窗口仍禁用，重新启用测试窗口后恢复。此前凭据框等待超时很可能触发这一问题，缺少当时的窗口事件追踪，无法确认右上角选项本身触发了异常。
- 用户通过独立本机窗口同意恢复输入。复核主窗口、所属进程和对话框状态后，仅对原主窗口恢复 Windows 输入。即时和稍后复查均显示同一窗口已启用、可见、进程有响应。未重启 JanusX、未代点选项、未连接远程服务器。此次只恢复现场，尚未修改凭据探针。后续修复应验证取消、超时和进程异常退出均不会锁住宿主，再恢复交互式真机验证。

## 2026-12-22 本地账号与凭据窗口复测

- 用户希望和 Windows 远程桌面一样只填写短用户名。目标机提供的账号前缀与完整主机名的前 15 个字符相符，WinRM 服务启用了 Negotiate。已核实的本地账号计算机名由宿主显式提供，探针在本机补全短用户名，接受相同的完整账号，遇到其他前缀会在请求前停止。预期主机名和明确核实的短名只做精确匹配。其他主机不能靠自动截断推断身份。
- Windows PowerShell 5.1 子进程在打开系统凭据框前建立并核对独立父窗口，失败即停止。16 项本机测试通过，覆盖短用户名补全、冲突前缀拒绝、主机名校验、401 响应分流和空白模态框的取消、超时及强制结束。两种本机 Codex 探针各通过 8 项。真实凭据框打开时已观察到它归属独立窗口，JanusX 主窗口保持启用且有响应。
- 第一次复测停在本机凭据窗口，等待超时后没有提交请求，原 JanusX 窗口仍可接收输入。改为独立置顶父窗口后，用户另行同意重开一次。观察到凭据框位于前台。使用核实后的账号归属和绑定的服务器证书发出一次只读查询，最终仍为 HTTP 401，响应列出了 Negotiate。没有取得系统摘要，没有自动重试或更改服务器配置。单独的本机回环实验确认 .NET 会为对应地址查询 Negotiate 凭据，实验未发送认证信息，不能证明远端接受凭据。
- 用户从服务器只读核对，未加入域，当前账号属于本地管理员组且并非内置管理员，`LocalAccountTokenFilterPolicy` 有效值为 0。与微软说明的[工作组 WinRM 限制](https://learn.microsoft.com/en-us/windows/win32/winrm/authentication-for-remote-connections)和[远程 UAC 过滤](https://learn.microsoft.com/en-us/troubleshoot/windows-server/windows-security/user-account-control-and-remote-restriction)一致。这是当前最有依据的阻碍。单凭 401 无法确认该次失败的唯一原因。保留安全策略，暂停该账号的 WinRM 登录尝试。
- **早期备选方向，已移出本期范围**　当时考虑保留已有授权的 WinRM 用于无桌面管理。仅有 RDP 访问权时，评估用户可见、明确授权的远程桌面会话。本机已在隐藏的独立 Windows Forms 容器加载并释放 [MsRdpClient10](https://learn.microsoft.com/en-us/windows/win32/termserv/msrdpclient10)，目标为空，`Connected=0`。未连接远程桌面，未验证登录、桌面操作或无人值守能力。先在隔离环境评估会话冲突、断开和停止控制，避免影响在用桌面。

## 2026-12-22 SSH 与 Docker 只读验证

- 用户优先需要管理远程 Docker 和配置文件。目标机已运行 OpenSSH 服务，用户通过已登录的远程桌面提供了 SSH 主机公钥并确认端口。该环境值得提前评估 SSH，产品接入方式尚未定案。之前另行核对的 UAC 已启用，当前账号的组列表未见远程管理用户组。没有继续尝试 WinRM。
- 本地 Windows OpenSSH 和 SFTP 客户端可用，用 `ssh-keygen` 校验了公钥格式与临时主机记录。首次验证针对原服务器仅启动一次 OpenSSH 连接，限定该公钥、一次密码提示和只读的主机名、Docker 客户端、本机命名管道引擎及 Compose 版本检查。关闭转发。已建立 TCP 连接，后续观察到 `CloseWait`，只结束了对应的本地 SSH 进程并清理临时文件。没有收到主机身份或版本结果，不能确定登录成功或归因于密码、账号权限或 Docker 状态。未重试，未查询业务文件、容器或日志，未改服务器配置。
- 现有 [Docker 插件](docker.md) 只接收本地管道或套接字。针对本机目标限制与 CLI 解析的 11 项测试通过，使用模拟数据。需分别验证远程 Docker 访问、配置文件实际位置和读写授权。SFTP、配置变更和远程容器操作尚未实测。

## 2026-12-22 SSH 等待确认后复测

- 用户反馈首次未看到窗口或未及时输入。改为本机终端先等待确认，按 F8 后才连接，Esc 或等待超时则取消。模拟验证通过，等待阶段不收取密码。用户另行授权一次只读验证，沿用已核实的主机公钥，由 Windows OpenSSH 直接提示密码。
- 远程主机名匹配，SSH 登录和远程 PowerShell 执行成功。读到 Docker 客户端 `29.4.3` 和 Compose `5.1.3`。本次用独立探针验证，未接入产品插件。连接已结束，未重试，未修改服务器配置或操作容器。
- 引擎查询限定在目标 Windows 的默认 Docker 命名管道 `npipe:////./pipe/docker_engine`，没有取得可识别的服务端版本。探针只保留结构化结果，未保留该命令的独立退出码或错误原因。本地模拟可识别常见版本格式，仍不能确认目标引擎状态、实际端点或 SSH 账号的引擎权限。后续应在授权范围内核对本机 Docker 端点与服务端版本，单独区分查询失败和版本解析失败。SFTP 和配置文件管理尚未验证。

## 2026-12-22 Docker Desktop 本机引擎检查

- 用户希望通过 SSH 管理 Docker Desktop，另行同意一次只读验证。在本地按 F8 后通过 SSH 核对主机名，Windows 上的 Docker CLI 当前连接目标为默认命名管道 `npipe:////./pipe/docker_engine`。只对该管道查询服务端版本及系统类型。SSH 退出码为 0，实际 Docker 查询退出码为 1，未取得版本或系统类型。诊断归类为管道找不到或无法打开，未保存原始错误，无法单独据此判定 Docker Desktop 是否停机。
- 已验证通过 SSH 执行远端 Docker CLI，尚未验证引擎访问和容器管理。未切换上下文，未探测其他引擎，未读取容器、日志或业务配置，未启停服务。
- 用户在同一台机器的远程桌面中执行了 [Docker Desktop 状态查询](https://docs.docker.com/reference/cli/docker/desktop/status/)和 [Docker 连接目标查询](https://docs.docker.com/engine/manage-resources/contexts/)。桌面与 SSH 都指向 `npipe:////./pipe/docker_engine`，桌面无法取得 Docker Desktop 状态。这台机器已确认有 Docker CLI 和 Compose，尚未确认 Docker Desktop 应用是否安装、是否运行或引擎是否可达。优先在桌面会话能正常返回服务端版本的机器上继续只读验证。
