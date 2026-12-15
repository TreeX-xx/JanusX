---
{
  "schema": "harness-note/2",
  "id": "76db499e-08e3-494e-8916-25e0b80ec482",
  "kind": "decision",
  "lifecycle": "accepted",
  "created": "2026-10-11",
  "updated": "2026-12-12T05:24:58.735Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/1967a4a6-263d-4993-8bb0-80994e05ef9a"
}
---

# Docker 官方插件与工具箱入口

## Problem

JanusX 需要面向本机开发的 Docker 日常管理面板，能与代码、终端和服务调试并排使用。2026-10-14 已放弃 Portainer CE 接入并移除相关代码。早期拟为核心新增 Docker pane 类型；现有插件平台已支持工具箱、工作区视图、全局工具布局和受信 native 后台，可以用独立插件承载。

## Decision

2026-10-29 用户确认：Docker 作为可选安装的官方插件，从工具箱打开，使用隔离页面与官方 native 后台、应用级单实例面板。首版封装本机 Docker CLI，容器终端和浏览器由宿主提供受控联动。现已按 xdo 实现七项能力的代码。2026-10-30 本地交付使用现有 `janusx-blueprint-20261026` 发布签名，生产 trust 增加 `official.docker` native 白名单；`release/10-30/official.docker-1.0.0.jxp` 与同目录重新构建的宿主配套，可手动导入，无需开发模式。真实 Docker 引擎验收和在线生产发布仍未完成，accepted 表示设计决定已接受。

### 功能范围

| 能力 | 首版范围 |
|---|---|
| 连接状态 | 选择已有本机 Docker、已有 WSL2 Ubuntu 或专用 Linux 环境；提供检测、显式安装／启动、进度、失败重试和重启待续；保留 Docker Desktop 入口 |
| 容器列表 | 名称、状态、镜像、端口；搜索；全部或仅运行中 |
| 常用操作 | 启动、停止、重启；显示进行中、结果和失败原因 |
| 容器日志 | 实时查看、暂停滚动、搜索、复制；有界历史与增量缓冲 |
| 容器终端 | 在 Docker 插件内部打开交互会话，标明容器名称；会话归属插件和容器，不加入项目终端列表 |
| 访问服务 | 点击已发布的 HTTP 服务地址，在既有内置浏览器打开 |
| Compose 分组 | 按项目标签分组，对现有容器整组启动、停止并显示逐项结果 |

首版不做镜像仓库、镜像构建配置、卷与网络管理、磁盘清理、远程环境管理，以及 Compose 文件编辑或创建部署。Windows 支持用户选择已有 WSL2 Ubuntu 或自愿安装专用 WSL2 + Docker Engine，无需 Docker Desktop。初始目标为已有本机 Docker，无法连接不根据一次失败推断具体原因或自动切换；macOS/Linux 暂不托管安装。

用户再次明确首版只管理本机，远程环境以后考虑；列出全部容器指本机所选引擎下全部容器，不指自动聚合远程 Docker。远程不是首版待定项。

### 入口、作用域与布局

启用后通过清单声明工具箱菜单和打开自身视图的命令，主面板使用 `location: "workspace"`、`scope: "application"`、单实例策略。重复点击定位已有标签并请求展开工具区，沿用现有菜单行为；不恢复独立顶栏 Docker 图标或打开即置灰的历史方案。停用移除入口和页面。

复用 extension pane、标签、拖拽和工具内部分屏，不再新增 Docker 专用核心 pane 类型。本机容器不归属代码项目，切项目保留已选容器、日志与工具布局。[全局工具布局](../../workbench/global-tool-layout.md)采用项目区和工具区两层分屏，工具可彼此分屏并与项目区并排，目前不能把全局工具和项目终端混排到同一个 pane；任意混排需要重新设计落点与原生视图所有权。

面板按 Docker Desktop 式全局管理器设计：列出本机引擎下全部容器，不按代码项目过滤；容器详情、日志和终端在插件内部呈现。没有项目时也能完整使用，切换或删除项目不改变容器选择、日志和终端连接。用户已确认采用容器列表加单详情区。

多容器页面已确认：主界面采用容器列表加单详情区，列表按 Compose 分组并显示搜索、状态和常用操作；详情切换概览、日志和终端。普通浏览不为每个容器自动新增标签。按容器保留详情页签、日志滚动位置和已打开的终端会话，切换选中容器不结束其它容器的 shell；终端连接属于容器会话，不随详情 DOM 卸载。需要同时对照时，后续提供显式固定第二个容器的入口，首版先不引入自由多标签和任意内部布局。

UI 沿用 JanusX 主题令牌，以 Codex 的简约工具界面为参考：紧凑列表、细分隔线、低对比选中态和下划线页签，不增加仪表盘卡片。插件宽度不超过 580px 时切换为列表／详情与返回导航，避免强塞双栏；日志和终端占用可伸缩正文区。

连接页按说明、运行环境、连接／安装操作的顺序排列，左对齐并限制正文宽度。环境选择使用插件内主题菜单替代系统原生下拉：图标与简短说明区分本机、已有 WSL 和独立环境，已有发行版单独分组，勾标记显示当前选择。浮层挂到页面根部，随可用空间向上或向下展开并限制高度，避免面板滚动区裁切；支持方向键、Home／End、Enter／空格、Escape、Tab 和点击外部关闭。重复选择当前目标不触发引擎切换。

[HTTP 请求工具](../../workbench/http-request-pane.md)独立规划，不作为 Docker 首版依赖。本次未确认其最终插件承载形式。后续可增加把容器服务地址带入请求页的联动，不为 Docker 首版扩展整个 HTTP 客户端。

### 插件与宿主边界

| 归属 | 责任 |
|---|---|
| Docker 页面 | 列表、筛选、分组、操作反馈、日志呈现和领域交互 |
| Docker native 后台 | 本机 Docker 探测、查询与启停、标签解析、日志采集和订阅回收 |
| JanusX 宿主 | 安装授权、工具箱、布局、后台监督、终端 PTY、内置浏览器和受控联动契约 |

普通隔离页面不直接联网或执行进程。现有网络接口仅支持受限公网 HTTPS，不能承担本机 Docker 连接和日志流。复用官方 native 服务，要求签名来源、插件与 signer 白名单及单独的 `runtime.native` 授权。native 具有用户 OS 权限，进程监督提供生命周期和故障隔离，不提供 OS 沙箱。遵循[插件契约](../plugin-contract-v1.md)，插件不导入宿主私有 store 或 IPC。

CLI 使用固定可执行文件与参数数组，不拼接用户 shell 命令。解析、验证并固定本地 endpoint，不能直接沿用可能指向远程的默认 context；查询、操作、日志和终端使用同一目标。首次安装必须点击页面按钮；再次打开时可启动已安装且归属已验证的托管引擎。已有 CLI 的远程 context 或连接失败不触发隐式切换。Engine API 保留为插件内部后续替换方案，不作为首版第二套实现。

### Windows 托管运行环境

用户进一步确认环境应可选择：既能使用已有 WSL Ubuntu，也能新建独立 Linux 环境，不能只提供固定专用环境。目标入口以简单的“运行环境”选择承载三条路径：连接已有本机 Docker、使用已有 WSL2 发行版、新建专用环境；不跟随代码工作区自动改绑。已有发行版展示名称和 Docker 检测结果，选中后连接已有引擎；缺少引擎时由用户明确点击在该发行版安装，不能因为检测就修改它。首批安装适配 Ubuntu，其它发行版先报告支持情况，不能复用 Ubuntu apt 脚本盲装。新建路径沿用专用 Ubuntu 与安装进度流程，适合与已有自动化工具或开发依赖隔离。

选择保存在应用级 Docker 插件配置中，管理列表明确显示当前目标，每次只操作一个引擎，不合并不同引擎的容器。切换目标时释放旧显示订阅和插件拥有的 shell，清空旧快照再连接新目标；不停止旧引擎或容器。原“切容器保留 shell”限定同一目标，跨引擎切换不允许旧会话被重绑。已有发行版视为用户环境，停用／卸载不删除、不整体终止它，也不覆盖其中已有 Docker 的配置。

代码与 Docker 位于同一 Ubuntu 时，容器可使用该环境中的 Linux 代码路径进行 bind mount；新建专用环境的同名 `/home/...` 不代表原 Ubuntu 的代码目录，不能暗示跨发行版路径天然互通。不同环境的 Docker 镜像／容器／卷分别归属各自引擎。独立环境提供文件、依赖和数据隔离，并不增加机器 CPU／内存；WSL2 的主机资源仍共享，已有任务占满物理资源时新建发行版不能自动解决。

三条路径及在线切换已实现。`environments.ts` 在插件 native 数据目录的 `environment.json` 保存目标；注册清单只运行有界的 `wsl --list --quiet`，选中后才检测 Linux 内核、Ubuntu 标识与 Docker。已有 Ubuntu 缺少 Docker 时先显示带发行版名称的确认，取消不安装；确认后从其现有签名仓库安装 `docker.io` 与 `util-linux`，检测到已有客户端或 daemon 则拒绝替换，不套用专用环境的配置脚本。已有 Docker 通过原 systemd／service 配置启动；WSL1 和其它发行版报告不支持，不自动转换。

后台切换时撤销旧目标请求并递增目标代次，迟到响应不能回填新列表或操作新会话；安装、探测、连接或容器启停期间拒绝重叠切换。宿主 `desktop.terminal.select` 独立验证注册清单及页面 owner，终端请求必须匹配所选可执行文件与发行版，仍固定 socket 与 Linux shell。切换通过 `desktop.terminal.reset` 回收旧 PTY，不向隔离页面开放任意命令。

`plugins/docker/src/main/managed-wsl.ts` 管理专用环境安装状态，`runtime-process.ts` 封装固定的 WSL／提权命令，`runtime-download.ts` 下载并验证 Ubuntu rootfs。未连接时显示简洁的运行环境区，连接后点击顶栏当前环境可切换。专用路径提供检测、安装并启动、下载进度、创建环境、安装引擎、启动、失败重试与重启待续。长操作在插件激活代次中执行，普通请求立即返回状态；关闭页面继续准备，重开恢复进度。停用取消当前准备请求并保留数据，重试使用 Windows 安装锁和 Linux flock，避免并行安装冲突。

专用运行环境固定为 `JanusX-Docker`，数据位于 `%LOCALAPPDATA%/JanusX/docker-runtime`，独立于插件私有数据目录，停用／卸载插件不删除发行版、镜像、卷或容器。Windows owner UUID 与 Linux `/etc/janusx-docker-owner` 一致才允许管理；未知同名发行版保持原样。导入后中断且未写入 Linux 标记时，只在 Windows 注册的 BasePath 精确匹配本托管目录后修复标记，检测阶段不写入。只接受 WSL2，不转换用户已有发行版，不更改默认发行版，不调用 `wsl --shutdown`／`--unregister`。

缺少 WSL 时，点击安装通过系统 UAC 执行固定的 `wsl --install --no-distribution --no-launch`。Windows 可能要求管理员权限和重启；页面提示重启后继续，不自动重启电脑。导入时遇到已知缺少虚拟化／WSL 组件的错误也进入该准备步骤，其余错误原样反馈。BIOS 虚拟化、Windows 策略和内核异常仍需用户处理。

Ubuntu Base 24.04.5 的 x64／ARM64 rootfs 使用官方 HTTPS 地址及代码内固定 SHA-256，经过应用代理流式写入，限制 256 MiB，不执行下载内容前的未校验文件；失败清除 `.part`，可复用校验通过的缓存。Docker Engine 从 Ubuntu 自带的签名 apt 仓库安装 `docker.io`、`ca-certificates`、`util-linux`，不执行网络下载的安装脚本、不关闭包签名验证。rootfs 下载走应用代理；专用环境 apt 和新启动的 dockerd 在配置应用／系统代理时，通过绑定 WSL NAT 网关对应 Windows 网卡的认证转接访问宿主代理；无代理时清除继承的代理环境变量后直连。只给本次进程传入代理，不修改全局 `.wslconfig`、防火墙、用户 apt 文件或 daemon 配置。已有 Ubuntu 沿用自己的代理配置。

转接端口与随机凭据保存在专用 runtime 的 `proxy.json`，插件重启可恢复同一端点；停用或退出关闭转接监听，容器／引擎仍运行，但经过该转接的镜像下载需要 JanusX 运行。Windows 防火墙需允许对应网卡，绑定失败显示可重试错误。网关变更或此前启动的 daemon 未携带代理时，需要重启专用引擎；首版不自动重启正在运行的引擎。WSL 手动终端仍可能显示 NAT 的 localhost 自动代理警告，转接不改变其全局自动代理行为。

WSL 查询、操作、日志和宿主 PTY 均通过 `wsl.exe --distribution <所选发行版> --user root --exec /usr/bin/docker --host unix:///var/run/docker.sock` 访问；不开放 TCP Docker API。PTY 请求只允许宿主已验证的当前发行版、该 socket 和 Linux shell。专用环境启动使用固定 dockerd 参数和 Linux flock，启动成功以实际 `docker info` 返回为准；Windows 通过 PowerShell `Start-Process -WindowStyle Hidden` 启动独立 WSL 客户端，避免 Node `detached` 的新控制台。关闭页面、停用插件和退出 JanusX 不主动停止引擎／容器。没有新增运行时删除、引擎升级或镜像管理界面。

宿主补独立的结构化容器终端请求和打开服务 URL 的接口。现有 `workspace.proposeTerminal` 是项目文本草稿交接，不用于此场景。容器终端在插件页面内展示，底层可复用宿主 PTY，但会话按插件激活代次、引擎和容器身份管理，不依赖项目、worktree 或页面实例。页面只持有可撤销的显示/输入连接，关闭页面不销毁后台会话，重开后在相同激活代次下重新绑定。新接口处理创建、重接、输入、输出、resize、关闭及撤销，不向页面开放通用命令执行。复用 PTY 不等于复用项目终端的归属和入口。

## Alternatives considered

直接将 Docker 加入核心可复用原生服务，但使业务、升级与主包耦合。现有扩展 pane 满足主要承载要求，选择独立官方插件，仅补可复用的宿主联动。

普通页面插件的权限不足以操作本机引擎，为所有插件开放任意进程或本地网络会扩大平台范围，因此采用已有受信 native 路径。直接连接 Engine API 可减少 CLI 依赖，但需处理命名管道、Unix socket 和流协议，先验证 CLI 路径再决定是否替换。

Portainer 曾引入登录态、自签证书和网页兼容成本，相关实现已移除；历史进度与验证保留在[Portainer 管理入口 Task](./tasks/docker-management-entry.md)。Dockge 偏重 Compose 管理，本轮不评估。2026-10-14 的新增 Docker pane 类型，以及更早的固定顶栏入口和多地址方案均被本次决定替代。

## Consequences

Docker 可按需安装并独立演进，宿主统一布局、终端与浏览器。首版仍需两个宿主联动契约、CLI 环境探测以及日志和附加进程回收，增加菜单不代表插件完成。

Compose 首版只管理现有容器，按 `com.docker.compose.project` 分组；无标签的容器独立列出，不推断项目/worktree。整组操作按容器名称稳定排序、逐个执行并保留逐项结果，部分失败继续处理其余容器；不实现 Compose 依赖编排，失败后由用户明确重试。操作提交后由后台完成，页面关闭不取消它，同一激活代次不接受重叠启停操作。

用户确认采用启动后后台保留的形式，与 CPA 管理页面的使用习惯一致。打开 Docker 面板后启动所需管理后台，关闭面板只释放页面和显示订阅，管理后台、已打开的容器终端及有界恢复状态保留；重开恢复所选容器、详情页签和仍存活的终端会话。关闭页面不回滚已经提交给 Docker 的操作。收起工具区、切项目和切容器均不结束连接。

显式关闭容器终端只退出对应 shell，不停止容器；容器停止后显示连接已结束。停用、重载、卸载、退出 JanusX 或后台崩溃回收插件后台及自有终端/采集进程，不停止 Docker 引擎、容器或无关终端。保留会话限定当前应用进程和插件激活代次，不承诺应用重启后恢复同一个 shell。重新打开时按需启动已安装的托管引擎；已有外部 Docker 保持用户自行启动。

后台保留不等于隐藏时持续渲染或无限采集日志。只有可见页面每两秒查询容器；隐藏页面停止查询并解除日志／终端显示组件，宿主 shell 继续读取输出。日志每次读取最近 500 行，再以 120ms 批次发送；采集端和页面各保留最多 256 Ki 字符，超限显示截断提示。关闭或切离日志页终止对应 follow，重开读取新 tail，恢复搜索和暂停滚动偏好，不承诺保留完整历史。

每个插件激活代次最多八个存活 shell，每容器一个；宿主按本地 endpoint 和完整容器 ID 固定目标。每会话保留 256 Ki 字符输出，页面 xterm 保留 3,000 行；重接按游标补读，超限重置显示并提示。用户可选 `/bin/sh`、`/bin/bash`、`cmd.exe`、`powershell.exe`，缺失时保留退出反馈，不自动猜测或安装 shell。显示偏好限制为 128 个容器、64 Ki 字符 JSON，仅在当前激活代次保留。

容器终端不需要选择目标工作区，无项目也可打开；异步请求按插件/引擎/容器身份绑定，不因切项目改绑。已发布端口不等于 HTTP 服务，可点击地址表达为访问候选，由用户发起打开，不自动探测全部端口。

## Implementation plan

主 Agent 已按 xdo 直接实施，不创建 Task、不改写历史 Portainer Task 的验收要求。下表保留原阶段出口作为检查依据；D1–D4 代码已实现，D0 的真实本机引擎试验及 D5 的真实引擎／发布验收仍待完成，不能以替身测试宣称全部阶段通过。

| 阶段 | 交付内容 | 阶段出口 |
|---|---|---|
| D0 关键路径试验 | 验证本机 CLI/endpoint、标签、短日志和交互 exec；试验独立终端、页面关闭后的后台持有与重接、浏览器联动 | 本地目标可固定，远程 context 被拒绝；无项目时 exec 和服务页面可达；关闭重开保持同一存活 shell，停用能回收；记录接口草案与平台限制 |
| D1 插件骨架 | 建议建立 `plugins/docker/`，独立 manifest、UI/native 构建和包校验；工具箱、应用级单实例视图；隔离 profile 的本地签名安装入口 | 真实桌面安装、授权和打开可运行；重复打开、切项目、收起恢复与停用清理正确 |
| D2 容器管理 | 连接状态、列表/筛选、启停重启、Compose 分组及整组启停、逐项结果、Docker Desktop 入口 | 界面与引擎一致；断连、容器消失、重复操作和部分失败有反馈，无远程误连 |
| D3 实时日志 | 有界 tail/follow 订阅、批次事件；自动滚动/暂停滚动、搜索和复制；截断与慢消费策略 | 持续输出时缓冲有界；关闭、重开、引擎重启和后台故障可恢复，无采集进程遗留 |
| D4 宿主联动 | 实现插件内终端和浏览器契约；后台按插件激活/引擎/容器持有终端，页面可解除显示并重接；传容器令牌或校验后的 URL | 真实输入、resize、退出及容器停止后的断开正常；无项目可用，切项目与关闭重开保持连接；停用撤销，正确处理端口和失效会话 |
| D5 回归与交付 | 签名包、兼容声明与 native 信任配置；主题、窄窗、分屏、安装升级回退、停用卸载和资源回收 | 类型/构建/契约回归通过，真实 Electron + 本机 Docker 七项验收有证据，形成可安装包与缺口清单 |

独立插件位于 `plugins/docker/`，只依赖公开 SDK；`src/main/plugins/container-terminals.ts` 提供宿主 PTY，`packages/plugin-sdk/src/container-terminal.ts` 定义结构化请求与输出。新增 `desktop.containers` 能力依赖 `desktop.native`／`runtime.native`；旧宿主拒绝未知能力。普通页面无进程权限，native 请求创建／读写／调整大小／关闭终端时校验存活页面 owner，后台清理不依赖已关闭页面。

现有插件宿主在页面关闭时调用 `lifecycle.release` 撤销页面 owner；终端已改由宿主的插件激活实例持有，native 服务保存容器到会话 ID 的映射，重开读取后重新附接。页面 owner 只控制当前输入和显示访问。native 服务启用时轻量启动，实际 Docker 查询和终端按需启动；每个命令以参数数组显式传递已检查的 `--host`，拒绝 TCP（含 loopback）及 SSH。已有本机 context 的 endpoint 变化仍须重新选择环境或重载，不能在原会话上隐式改绑。日志使用 native 批次事件，页面 release 和后台 stop 双重回收采集进程。

先覆盖当前 Windows 的真实 Electron 和 Docker；macOS/Linux 未实测时保留为平台缺口。自动验证覆盖 CLI 参数与本地目标、数据解析、操作并发/失败、日志限额/回收、宿主授权/失效和菜单/布局生命周期；替身不能代替真实引擎验收。

`npm run dev:docker` 构建本地签名包并在 `.cache/docker-local/profile` 隔离启动，设置中启用后从工具箱打开；`-- --prepare-only` 只准备包，实际路径记录在 `.cache/docker-local/build.json`。该本地 signer 仅被 Docker 开发入口信任，普通 `npm run dev` 和正式应用拒绝导入属于预期边界。未修改生产 trust 或目录；生产签名、目录与 Release 发布仍待后续交付。

本轮默认开发实例正在运行，launch lock 按设计阻止覆盖；已另行生成 `.cache/docker-runtime-preview/build.json` 指向的可审阅包，未更改运行实例。加载新增宿主 WSL 契约需要关闭旧开发实例并重新执行 `npm run dev:docker`，只替换插件 UI 不足以使用 WSL 终端。

## Validation and open questions

2026-10-30（本地时间）用户实测创建专用环境后出现 Windows Terminal 与“localhost 代理未镜像到 WSL，NAT 不支持 localhost 代理”提示。只读检查确认系统代理启用且使用回环地址，`JanusX-Docker` 为运行中的 WSL2，固定 socket 的 `docker info --format '{{.ServerVersion}}'` 返回 `29.1.3`，同时复现代理警告；因此警告未阻断本次引擎查询，不代表 apt 或镜像下载代理可用。未修改网络配置、启动／停止引擎或操作容器；该精简 rootfs 不含 `/usr/lib/wsl/wslinfo`，网络模式以 WSL 自身警告为证。

引擎 WSL 进程与 OpenConsole／Windows Terminal 在同一秒内创建，前者由插件 Electron 后台启动并执行专用环境的 dockerd。结合当时 `runtime-process.ts` 的 `detached: true`、`stdio: 'ignore'` 与 `windowsHide: true`，最可能是独立控制台被默认终端托管。现已改为隐藏 Start-Process 并补专用 NAT 代理转接。Windows 原生控制台替身调用实际 `launchEngine` 的父进程退出后，子进程仍存活且未新增 WindowsTerminal 进程；直接去掉 detached 的对照失败，证明不能仅删标志。该替身验证不替代真实 WSL 重新安装、窗口与 daemon 退出存活验证。

用户要求先移除刚创建的专用环境以便重测。已核对 Windows 注册 BasePath 精确为 `%LOCALAPPDATA%/JanusX/docker-runtime/distribution`，且 Linux owner 与 `owner.json` 一致，然后明确执行 `wsl --unregister JanusX-Docker`。发行版／虚拟磁盘已移除，`NewAPI-WSL` 保留；保留已校验 rootfs 缓存与 owner 文件，重测仍会重新导入和安装。未在修复验证中重建真实发行版。

本次运行 9 个相关单测文件共 80 项通过，含真实 HTTP 代理转接认证／转发／端点恢复／关闭和安装／daemon 的代理注入；专用安装器的一项真实 Electron 替身桌面流程通过。隐藏后台原生替身验证命令为 `node .cache/verify-docker-background.mjs`，输出父进程已退出、子进程仍存活、零新增 WT；公开 SDK 仓库外构建与严格类型检查通过。NAT 内实际 apt 与拉镜像仍留给用户重新创建后验证。

连接页与环境菜单优化已运行 `npx playwright test --config playwright.docker.config.ts --workers=1 --grep "managed runtime"`，一项扩展桌面流程通过，覆盖菜单键盘选择／Escape／外部关闭、深色与石板色窄窗浮层边界，以及原有安装确认、切换和终端重接；已检查两张菜单截图。此次另运行 25 项 Docker 环境与服务单测、根目录及插件严格类型检查、公开 SDK 仓库外构建、主题与 i18n 检查，均通过。

2026-10-29 已运行 Docker、PTY、插件平台及 CPA 相关 18 个单测文件，共 263 项通过。覆盖本地 endpoint 拒绝远程、固定 CLI 参数、列表与端口解析、分组部分失败和并发拒绝、日志缓冲与回收、页面关闭后 session 重接、宿主 owner 与浏览器边界，以及检测无软件修改、专用 WSL2 安装／重试／锁／归属、已有 Ubuntu 安装确认／沿用服务配置／目标持久化、不支持系统拒绝安装、跨目标迟到响应拒绝、停用取消、下载篡改与大小限制、UTF-16 管理输出和 WSL 终端目标绑定。

`npx playwright test --config playwright.docker.config.ts --workers=1` 两项完整桌面流程通过，使用合成 Docker CLI／安装器与真实 Electron／PTY 检查无项目打开、服务浏览器、日志复制、终端输入、关闭重开同一 shell、切项目、停止容器回收 shell、停用不停止容器及远程 context 拒绝；运行时流程覆盖首次准备失败后重试、关闭页面后继续、就绪自动连接、WSL 日志／终端、切到已有 Ubuntu 后结束旧 PTY 且保留旧容器运行、重开保留所选环境与 shell，以及 Ubuntu 安装确认／取消。已复核深色宽／窄窗、纸面主题窄窗和 Ubuntu 安装确认截图。替身证据不替代真实引擎验收，测试不会安装 WSL 或修改真实发行版。

`npm run plugins:docker:check` 通过公开 SDK tarball 的仓库外安装、类型检查、构建、包校验及实际后台 bundle 启停；根目录和插件严格未使用检查、受影响宿主 lint、`npm run build:app`、主题／i18n／包边界／打包排除检查均通过。`npm run check:notes` 为 0 errors，保留 17 项既有跨仓引用诊断。检查记录不代表运行了完整仓库 verify 或真实 Docker 验收。

此前替身验证没有安装或修改本机 WSL／Docker；后续用户自行完成真实安装，本次仅按明确要求注销其刚创建的专用环境。真实 WSL2 安装、UAC／重启、Ubuntu apt 安装、dockerd 独立客户端在退出后的存活、容器启停和 localhost 端口转发仍缺完整自动验收；macOS/Linux 同样未实测。已从官方 HTTPS 获取并核对 rootfs SHA256SUMS 与资源目录；早期额外尝试下载完整 rootfs 作现场校验时网络在 180 秒超时，未取得完整包，不记为该次下载通过。应用中仍执行完整 SHA-256 校验后才导入。

当前 Docker Desktop 打开入口只实现 Windows 和 macOS，Linux 返回不可用。后台 exit／SIGTERM 钩子回收 CLI 采集，宿主在 native 失效时回收 PTY；不可捕获的 OS 强杀之后，CLI 后代进程的立即回收没有保证和实测证据，仍需验证或补强。停用安装请求会结束 Windows 客户端，但 WSL 中已经提交的 apt／导入可能继续，重试通过安装锁及幂等检查收敛。需要在可用本机 Docker 上运行七项验收、安装与引擎重启及停用回收检查，再判断 D0/D5 出口；无法据此宣称发布就绪。

产品选择已确认：首版仅本机；容器列表加单详情区；切容器保留会话；关闭面板后后台与存活终端保留。剩余问题为连接、资源预算和重接实现的实测，不再重复询问这些产品选择。
