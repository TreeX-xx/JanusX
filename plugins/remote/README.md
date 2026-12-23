# Remote · 管理 Windows 文件和 Windows / WSL Docker

从 JanusX 右上角工具箱打开 Remote。它和文件树、Git 共用工具区的标签页，可与对话并排、分屏或收起。再次打开会定位到当前标签。每个受管 Codex 会话有独立的 SSH 连接、目录授权和操作记录。写入、传输和容器操作均由用户逐次审批。

## 安装范围

Remote 0.2.0 的[签名候选包](https://github.com/TreeX-xx/JanusX-Plugins/releases/tag/remote-v0.2.0)面向包含 Remote 会话接口的 Windows x64 宿主。最低版本设为 JanusX 0.9.14。公开的 0.9.13 缺少该接口和原生插件授权，无法安装。兼容桌面版发布前，可使用 [dev 分支](https://github.com/TreeX-xx/JanusX/tree/dev/plugins/remote) 的独立开发入口体验。签名包只安装在控制端。

## 本地使用

在已安装 JanusX 主工程依赖的工作树根目录执行以下命令。

```powershell
npm run dev:remote
```

首次运行会准备 Remote 的独立依赖。`npm run plugins:remote:setup` 按锁文件链接本工作树的 SDK 和 UI，避免使用旧副本。开发版使用 `.cache/remote-local` 下的本机签名和独立 JanusX 配置目录，使用本机已有的 Codex 安装和用户配置。可以用 `npm run dev:remote -- --prepare-only` 只构建插件包。开发签名仅供对应的本地宿主使用。正式分发需要正式签名、兼容的宿主和目录发布。

1. 在这个窗口添加项目，在「设置 → 插件」中为该项目启用 **Remote**。
2. 新建或续接项目内的 **Codex 对话**，再从右上角工具箱打开 **Remote**。已运行的旧客户端不会热加载工具。面板显示「仅面板」时，仍可手动操作。
3. 填写 IP、Windows 用户名、密码。默认端口 22，其他端口和备注名在「高级设置」。需要时可使用完整账户名。不要把密码写入对话或命令行。
4. 首次连接时，通过独立可信渠道核对服务器主机密钥的 SHA256 指纹。相符后点「指纹一致，继续」。本机按主机和端口记住指纹，密钥变化会在提交密码前停止。不会保存登录密码或自动重试。
5. 「绑定当前 Codex 会话」默认开启。取消勾选可仅使用面板。点击主机名可解除绑定或断开。收起面板后，已绑定的会话仍可调用工具。点击会话里的主机标记可以返回。切换会话时使用各自的目标，结束受管会话或停用插件会释放对应连接。
6. 连接后先看 Windows 概览，再明确选择一个已运行的 WSL 发行版。Docker 列表使用当前选中的环境。CPU 和内存注明 Windows 主机及采样时间。可开启 15 秒采样，仅在概览或 Docker 页可见时采样。

从旧开发版升级时，先保存草稿并正常关闭旧的开发窗口。运行 `npm run plugins:remote:setup` 更新插件依赖，然后运行 `npm run dev:remote`，新开或续接 Codex 对话。正在运行的旧客户端不会自动获得新工具。

## 浏览远程桌面文件

1. 在 **Windows → 文件 → 远程目录** 中点击 **远程桌面目录**，或输入远端文件夹的完整路径。桌面由 SSH 登录账号的 Windows 已知文件夹决定。首次打开仅供面板浏览。
2. 点击文件名预览。支持小型 UTF-8 文本、常见图片、Word `.docx` 正文和 Excel `.xlsx` 的单元格文本。Office 预览不保留排版、不计算公式。文件名筛选支持「包含子目录」，递归搜索只查名称，遇到范围上限会标明结果不完整。
3. 若要让 Agent 查阅，点击 **共享给 Codex → 确认共享目录**。这会授权当前会话读取该目录及子目录中的支持文件，内容可能进入模型上下文与记录。请优先选择具体业务文件夹，避免共享包含敏感文件的目录。切换子目录不会缩小已共享的范围。可随时在面板查看根路径，处理待审批操作后撤销共享。更换根目录、切换运行环境、解除绑定或断开连接会撤销原目录授权。
4. 可对 Codex 说「在共享目录里找 compose.yaml 和 nginx.conf，告诉我有哪些匹配项，先不要修改」，或「把 notes.txt 复制到 Archive，提交变更让我看」。在面板中查看来源、目标、操作人和差异，再批准一次或拒绝。批准后用操作编号复查。
5. 文件右侧的更多操作可下载、复制、移动或重命名、移除文件。新建文件和文件夹、上传在搜索框右侧。移动和复制使用相对于已打开根目录的目标路径。移除会将文件改名为同目录唯一备份，可在 **记录 → 对应操作 → 预览恢复文件** 中批准恢复。记录限本次会话，断开前请保留需要的备份路径。没有永久删除或递归删除。
6. 上传时先填写远端文件名，下载时保留原扩展名。由用户在系统对话框选择本地文件或保存路径，核对后批准。本地路径不交给模型。新建、移动、复制、恢复和传输不会覆盖已有文件。传输失败或断线后，先检查目标及同目录的临时文件，再决定后续处理。

若需校验并重载 nginx，使用 **文件 → 配置文件** 选择单个配置和对应容器。WSL 环境直接显示此配置入口。单文件授权与目录共享各自独立。普通目录编辑只更新文件，不会重启容器或重载服务。可在绑定后说「读取 nginx 最近 50 行日志，解释 413 错误，暂时不要改配置」。

## 接入条件

| 范围 | 实际行为 |
| --- | --- |
| Windows | 要求已可达的 SSH 服务允许密码登录、执行 Windows PowerShell 和相应操作。接入不安装软件、不开端口、不启用服务、不更改远端系统设置。SSH 可能留下常规登录记录。 |
| Docker | Windows 支持 `docker_engine`、`dockerDesktopLinuxEngine`、`dockerDesktopWindowsEngine` 本机命名管道。WSL 支持 `unix:///var/run/docker.sock`。需要该环境中已有可用的 Docker CLI、正在运行的引擎和账户权限。命令逐次核对端点，不切 Docker 上下文，不回退到 TCP 或其他机器。 |
| WSL | 按当前 SSH 账户枚举已运行的发行版，每次操作前复查。忽略 Docker Desktop 内部发行版。需要 `/bin/sh` 和常用 GNU 文件工具。不会主动安装或启动发行版。枚举和后续调用间仍有状态变化窗口。 |
| Windows 目录 | 仅接受本地盘符下的指定目录。限制系统目录、隐藏项、重解析点、可疑名称、路径穿越和设备路径。网络共享及部分重定向桌面、云占位文件可能无法打开。每页 50 项。递归搜索最多检查 128 个目录、5,000 个条目，返回前 50 个匹配文件。 |
| 文本与办公文件 | 支持 UTF-8 的 TXT、MD、CSV、TSV 和配置文件，编辑上限 32 KiB。文本和 LOG 预览上限 2 MiB，长文本只截取部分内容。DOCX、XLSX 上限 8 MiB，PNG、JPEG、WebP、GIF 上限 1 MiB。旧式 DOC、XLS、PDF、压缩包等可传输，不直接预览。过滤无法识别所有机密。 |
| 传输 | 复用已有 SSH 连接上的 SFTP，单文件最多 64 MiB。仅支持允许的文件类型。写入前检查目标和内容版本，完成后比对摘要。SFTP 不可用时仍可列目录、预览不超过 32 KiB 的支持文件和执行受控文本操作。 |
| 单个配置 | Windows 或已运行的 WSL 发行版。限非空 UTF-8、最大 32 KiB、后缀 `conf / ini / toml / json / yaml / yml / properties`。使用固定脚本检查路径和版本，写入时在同目录保留备份。 |
| 日志 | 「终端」展示容器日志，默认 50 行，工具最多请求 200 行，展示与返回内容最多约 24,000 个字符。过滤常见凭据和 URL 查询参数，无法保证识别所有敏感内容。绑定后获准的内容可能进入模型上下文和会话记录。 |
| 范围 | 每个托管会话一个 SSH 目标。当前没有跨主机批量操作、自由命令行、凭据保管、自动部署或 WinRM 接入。远程桌面能登录并不能确认 SSH 或引擎权限。 |

## 工具和审批

宿主仅向受管 Codex 客户端注入本次启动的 MCP 参数。已有同名配置时另取名称。会话、线程、项目和插件生命周期都参与授权，服务器地址和登录信息由面板提供。

| 工具 | 目的 |
| --- | --- |
| `remote_get_overview` | 刷新 Windows 指标、运行中的 WSL 列表、已选 Docker 引擎和文件路径 |
| `remote_list_containers` | 查看当前引擎的容器及完整 ID |
| `remote_read_logs` | 按列表中返回的 ID 读取过滤后的日志 |
| `remote_read_config` | 读取面板已打开的唯一文件和内容版本 |
| `remote_propose_config` | 用版本号和唯一匹配的原文片段提交变更预览 |
| `remote_propose_container` | 按完整 ID 提交启动、停止或重启申请 |
| `remote_list_directory` | 用空参数获取共享根目录及 folderId，后续按相对路径分页或按名称搜索 |
| `remote_read_file` | 读取共享范围内的文件预览及版本，图片通过 MCP 图片内容返回 |
| `remote_propose_file` | 请求新建文件或目录、编辑、移动、重命名、复制、移除、上传或下载。模型无法传入本地路径或批准操作 |
| `remote_get_operation` | 按操作编号查询该会话的 Codex 操作结果 |

审批 5 分钟有效，单次消费。拒绝或过期不会写入。执行前复核当前会话、容器身份、启动时间和文件版本。用户可用「关闭并撤销访问」取消文件授权。SSH 断开后不补发变更。查看「记录」核对操作人、目标、阶段和结果，记录仅保留在本次会话内。

- 默认只替换文件。保留字节序标记和常规换行风格，校验 JSON 语法，写入前再比较 SHA256。使用同目录临时文件、备份与替换，完成后回读。多方并发编辑仍应使用维护窗口。Linux 文件需允许创建同目录备份硬链接及替换，无法核对所有文件系统扩展属性。
- 如果在打开 `.conf` 文件时选择 nginx 容器，插件在写入前后分别核对容器内 `/etc/nginx/nginx.conf` 或 `/etc/nginx/conf.d/<同名文件>` 的摘要。要求容器提供 `sha256sum` 和 nginx。单文件挂载在原子替换后可能仍指向旧内容，此时停止重载并尝试恢复。校验通过才发出重载信号，随后核对容器运行状态及可用的 Docker 健康状态。应用 HTTP 可用性需另行确认。
- 确认失败时，在文件版本仍匹配的前提下尝试恢复。对断线、超时等无法确认的变更不重放。结果为「结果未知」时，先检查实际文件、同目录 `.janusx-*.bak` 备份和容器状态。已发出的远端请求可能仍在执行。

## 隔离验证

在工程根目录执行。桌面验证使用临时独立宿主，签名安装后通过真实工具箱操作。它需要可用的 Electron 构建环境。两个 Codex 验证需要真实的 Codex 客户端，可通过 `JANUSX_TEST_CODEX_BIN` 指向其本机可执行文件。

```powershell
npm run plugins:remote:setup
npm run plugins:remote:check
npm run test:remote:codex
npm run test:remote:desktop
```

- 单元测试在本地临时目录运行 Windows PowerShell、NTFS 文件替换与冲突检查，并在可用时运行 Bash 脚本。Windows CLI 参数、WSL 名称和编码通过临时测试程序验证。
- 集成测试通过本机回环 SSH、内存 SFTP 服务和独立原生插件进程验证身份确认、目录授权、预览、传输、审批、冲突、恢复、断线和会话隔离。远端 Windows、Docker 与 WSL 响应由测试程序构造。Windows 文件脚本另在临时目录实际运行。
- 使用真实 Codex app-server、MCP 和本地模拟的模型响应。桌面截图输出到 `artifacts/plugins/remote/`。测试不使用日常 Codex 配置、真实业务文件、外部模型或在用服务器。

[第二版设计图](https://github.com/TreeX-xx/JanusX/blob/dev/docs/assets/plugins/remote/v2/README.md) · [ssh2 客户端](https://github.com/mscdex/ssh2) · [WSL 命令](https://learn.microsoft.com/en-us/windows/wsl/basic-commands) · [Docker CLI](https://docs.docker.com/reference/cli/docker/) · [nginx 参数](https://nginx.org/en/docs/switches.html)
