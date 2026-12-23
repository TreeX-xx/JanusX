# Windows Remote 可行性验证

目标是验证一个已授权的 Codex 会话能否得到一次 Windows 系统摘要，并让面板订阅端看到同一次操作。另有仅限本机的可逆操作实验。产品方案和实测记录见 [Remote 插件方案](../../../.weave/plugins/integrations/remote.md)。

## 本机验证

在 Windows x64 仓库根目录运行。需要仓库依赖、Node 24、默认路径的 PowerShell 7、Windows PowerShell 5.1 和 Codex CLI。默认查找 npm 全局安装的 Windows x64 codex.exe，其他路径可用环境变量 `JANUSX_TEST_CODEX_BIN` 指定。

```powershell
node --test tests/plugins/remote-probe.test.mjs
node scripts/plugins/remote-probe/probe.mjs
```

第一条运行授权、输入、撤销、并发、错误及本机证书测试。Windows 上的窗口测试在独立子进程内检查 Windows PowerShell 5.1 实际选中的父窗口，用空白对话框模拟取消、超时和强制结束，不收取凭据。证书测试使用临时自签名证书和随机回环端口，不向系统导入证书。

第二条使用 JanusX 采用的 CodexManagedTransport 启动真实 app-server。模型回复由本机 Responses 测试服务生成，工具发现、调用、返回和线程事件由 Codex 处理。默认由 PowerShell 7 在独立进程中启动 Windows PowerShell，通过 PowerShell 远程处理协议（PSRP）执行固定查询。数据走本机进程管道，无需启动 WinRM。

成功时主探针输出 CLI 版本和八条 PASS，退出码为 0。它核对会话身份、目标、单次调用、面板与对话中的操作编号和数据，并在独立的临时 CODEX_HOME 里测试同名项、重载、移除与重启续接。磁盘重载实验仅使用固定样例，真实采样入口通过线程配置传递。正常结束后清理临时目录与所启动的进程。面板用内存订阅器代表，未启动 Electron。

## 本机可逆操作

```powershell
node scripts/plugins/remote-probe/probe.mjs --local-marker
```

此模式仅注册本机测试工具 `local_verify_session_marker` 供主测试会话使用。Codex 经 MCP 触发一次固定实验，在新建的本机 Windows PowerShell 进程内创建随机变量，分次调用读回、删除并检查变量已不存在。只有进程不同、读回一致且清除成功才通过。工具仅返回三个布尔值和操作元数据。该模式拒绝主机参数，不能与远程模式合用，也不能验证远程账户权限。

## 单台测试机复测

仅在另行获准的机器上使用。先由管理员确认现有 WinRM HTTPS 端点、证书覆盖的主机名、预期 Windows 计算机名和当前 Windows 身份的访问权限。下例使用保留示例域名。

```powershell
node scripts/plugins/remote-probe/probe.mjs --winrm-https test.example --expect-computer TEST
```

该命令将本机采样替换为对指定主机 5986 端口的一次 `Invoke-Command -UseSSL`。它使用当前 Windows 登录身份，不接受账号和口令参数，不更改信任列表、证书或服务配置。无重定向、自动重试或备用连接。连接可产生正常系统审计记录。遇到错误请先查明原因，重新运行会创建一次新的授权尝试。

只读取 Win32_OperatingSystem 的计算机名、系统版本、空闲物理内存和进程总数。先核对计算机名，仅将后三项和操作元数据交给测试会话。身份不匹配返回 `HOST_MISMATCH`，宿主等待超时返回 `TIMEOUT`，其余采集或数据校验错误返回 `READ_FAILED`。失败后同一授权不可重试。远程模式不提供任意命令、日志、文件、进程明细或写操作。

## 已经独立确认服务器证书的场景

对于使用自签名证书的现有 WinRM HTTPS 端点，独立实验支持把一个已核实的 IPv4 地址与唯一一张服务器证书绑定。管理员应通过已经验证身份的管理通道确认实际监听器证书，并获取该证书的 SHA-256 指纹（64 位十六进制）。不要直接信任网络首次返回的证书或把 Windows 常见的 40 位指纹用作此参数。此模式不写系统信任库或 TrustedHosts。证书轮换后会拒绝连接，需独立核对新证书。

```powershell
# 示例变量由受信任的本机记录提供。仅在获准的测试机运行。
node scripts/plugins/remote-probe/probe.mjs --winrm-https $address --expect-computer $computer --verified-cert-sha256 $verifiedSha256
```

对于已从可信管理通道核实的本机账号，可在上面命令末尾加 `--local-account-host $accountHost`。变量取该机 `whoami` 输出中反斜杠前的计算机名。需先确认这是本地账号，不能填域名。此模式要求该值与预期计算机名一致，或在长主机名下与其前 15 个字符完全一致。不能只凭截断推断机器身份，未指定此参数时不会自动截断。

在该模式下，凭据框只需填用户名和密码。客户端在发请求前补全账号所属计算机，也接受相同的完整账号。其他前缀和 UPN 在本机拒绝，不轮换账号或认证方式。查询结果中的计算机名必须完整匹配预期计算机名或明确提供的本地账号计算机名。成功时探针控制台只输出已核实的版本、可用内存和进程数作为采样数据。

探针为系统凭据框创建本进程独立的置顶父窗口。无法确认窗口归属时在提示前停止，避免凭据窗口超时后 JanusX 主窗口仍被禁用。

Windows PowerShell 5.1 使用系统凭据对话框，限时 150 秒（包含请求时间）。仅在本机输入授权账号和密码，凭据不经过命令行、Node、MCP 或模型。每次 TLS 建连都核对目标和证书，禁止代理、重定向、默认凭据、Basic 认证及切换到 HTTP。只使用 Negotiate 和一次固定的 WS-Management 查询，指定上述四个字段，不创建远程 Shell。网络故障、取消和认证失败均不自动重试。协议认证可能包含多次 HTTP 交互。

独立的 `pinned-overview.ps1 -IdentifyOnly` 仅发送匿名 WS-Management Identify。返回 HTTP 401 表示端点要求认证，不能据此判断账号权限。凭据窗口超时返回 `INPUT_TIMEOUT`，取消返回 `INPUT_CANCELLED`，收到服务器的 HTTP 401 则返回 `HTTP_401`。`-LoopbackFixture` 只允许本机 127.0.0.1 上的无凭据测试。普通远程模式仍走系统默认证书验证。本实验尚需预先提供证书身份和计算机名，未实现三项输入的产品界面。

提交凭据后若仍收到 401，控制台仅报告最终响应是否列出 Negotiate，不输出质询内容。该信息无法证明认证已成功。先核对账号是否获准通过 WinRM 访问。工作组中的普通本地管理员即使能登录远程桌面，仍可能受到[远程 UAC 过滤](https://learn.microsoft.com/en-us/troubleshoot/windows-server/windows-security/user-account-control-and-remote-restriction)的限制，详见微软的 [WinRM 认证说明](https://learn.microsoft.com/en-us/windows/win32/winrm/authentication-for-remote-connections)。不要自动重试、切换认证方式或更改服务器安全策略。

## 验证边界

回环 MCP 使用每个入口独立的临时随机票据，调用还要匹配宿主绑定的线程 ID。模拟的另一个会话只能读取固定样例。此测试覆盖正常受管客户端下的会话隔离，不证明同账户恶意进程隔离、生产凭据托管、签名插件安装或真实云模型决策。临时配置重载会影响多个已加载线程，不应用来给单个会话授权。

接口参考见 [Codex app-server](https://developers.openai.com/codex/app-server/) 和微软的 [Invoke-Command](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/invoke-command)。
