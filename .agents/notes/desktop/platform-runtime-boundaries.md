---
{
  "schema": "harness-note/2",
  "id": "c2c09ecc-91cc-4fa8-a624-cfa56f47e0a6",
  "kind": "note",
  "lifecycle": "draft",
  "created": "2026-11-14",
  "updated": "2026-12-15T09:44:13.008Z",
  "class": "architecture",
  "tags": ["cross-platform","runtime","orca","macos"],
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/3a4dc304-70dd-49e4-b46a-ee2fc0fbc83e",
  "relations": [
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/5b300170-6b75-400d-998e-1d699dd7d591"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/740aaee0-02b5-40e3-85ec-11088db634a1"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/bc53c6cc-29fb-59db-a0cf-1e32eaf2fc0a"}
  ],
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/shared/workspace-runtime.ts","role":"implementation"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/workspace/runtime.ts","role":"implementation"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/external-cli/service.ts","role":"implementation"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/terminal/manager.ts","role":"implementation"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/shutdown/process-tree.ts","role":"implementation"},
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/sessions/session-registry.ts",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/platform/process-host/core.ts",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/platform/runtime-context.ts",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/external-cli/provider-paths.ts",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/shared/runtime/path-identity.ts",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/shared/runtime/capabilities.ts",
      "role": "implementation"
    },
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"scripts/check-runtime-boundaries.mjs","role":"test"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"scripts/check-macos-resources.mjs","role":"test"},
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": ".github/workflows/runtime-platform.yml",
      "role": "implementation"
    }
  ]
}
---

# 跨平台运行时的目标、进程与路径边界

## 目标与状态

桌面所在的系统和命令的执行目标分开处理。例如在 macOS 上打开 SSH 工作区，窗口属于 macOS，CLI、HOME 与会话记录属于远端。目标离线时显示连接状态，不能在本地重做远端操作。

[本机平台](../../../src/main/platform/local-platform.ts)和[目标上下文](../../../src/main/platform/runtime-context.ts)分别提供宿主信息和运行身份。[静态检查](../../../scripts/check-runtime-boundaries.mjs)按文件和调用种类比较[存量基线](../../../scripts/runtime-boundary-baseline.json)，既检查新增调用，也检查已经失效的例外。

设计预览通过[进程宿主](../../../src/main/platform/process-host/core.ts)的 `forkNodeModule` 启动本机 Node 子进程。目录枚举和窗口通过 `localPlatform()` 读取宿主信息，渲染层通过 `localExecutionPlatform()` 识别本机平台。0.9.13 合并验证时，运行时边界检查未发现超出基线的调用。

## 设计与迁移边界

| 行为 | 负责模块 | 调用方需要保证 |
| --- | --- | --- |
| 选择执行目标 | [工作区运行时](../../../src/main/workspace/runtime.ts)和[共享契约](../../../src/shared/runtime/contracts.ts) | 保留旧记录和工作区身份。切换目标后不能复用上一个目标的连接、目录和权限。 |
| 定位 CLI | [环境](../../../src/main/platform/environment.ts)、[命令解析](../../../src/main/platform/command-resolver.ts)和[启动参数](../../../src/main/platform/cli-launch.ts) | 检测、安装复核与实际启动使用相同的搜索路径和配置。包名、登录和恢复参数由各 CLI 适配器决定。 |
| 启动和结束 | [进程宿主](../../../src/main/platform/process-host/core.ts)、[PTY 驱动](../../../src/main/terminal/pty-driver.ts)和[进程树](../../../src/main/shutdown/process-tree.ts) | 普通进程保留参数边界、超时和取消。PTY 单独维护输入、尺寸和退出。只回收当前宿主确认拥有的进程。 |
| 匹配已有会话 | [路径身份](../../../src/shared/runtime/path-identity.ts)和[会话记录](../sessions/records/module.md) | 比较键、展示名和真实文件路径分别保存。保持 POSIX 大小写差异，在数据所属端读取转录和 SQLite。 |
| 向界面报告能力 | [能力定义](../../../src/shared/runtime/capabilities.ts) | 分辨不可用、未验证和暂时断线，说明原因。完整环境变量留在执行侧。 |

共享引擎通过公开接口接入。宿主还要单独验证窗口、签名、系统权限、更新和打包资源。

## 验收清单与执行证据

| 验收 ID | 可观察结果 | 所属批次 |
| --- | --- | --- |
| AC-01 | 新增业务直接启动／错误平台判断被门禁阻止，合法驱动与类型导入不误报 | P0、P5 |
| AC-02 | 缺省／旧 windows 记录继续读取，local 内部语义与目标 OS 分离，既有身份不变 | P1 |
| AC-03 | 远端断线不落到本地执行，本地退出不终止远端持久任务，输入和安装不被自动重放 | P1—P5 |
| AC-04 | 检测、安装核验、实际启动路径／版本／环境一致，环境变化使旧解析失效 | P2、P3 |
| AC-05 | CLI 参数逐项保真，超时／取消／输出限制有效，终止未确认不报成功 | P2、P3 |
| AC-06 | 私有安装、SHA 校验、失败恢复、OpenCode 渠道、DSH profile 规则保持 | P3 |
| AC-07 | 共用 shell 选择与 PATH 规则，PTY 交互、resize、回放和退出不回归 | P2、P3、P6 |
| AC-08 | 会话目录与启动配置同源；不同目标及大小写敏感项目不混合，旧原始路径不被改写 | P4 |
| AC-09 | 本地／远端列表、详情与恢复归属一致，SQLite/WAL 在数据拥有端读取 | P4 |
| AC-10 | 能力状态和原因在各入口一致；不支持与未验证分别表达 | P3—P6 |
| AC-11 | 在仓剩余低层调用全部有合理归属；未迁移引擎依赖单列，不声称已统一 | P5 |
| AC-12 | Windows 原生链路和当前使用功能通过；Mac 每个声明支持的目标有独立真实证据 | P6 |
| AC-13 | Mac 发布包满足声明的架构／最低版本／权限／签名与升级要求，未测项显式保留 | P7 |

P0 到 P7 是原迁移的阶段编号。旧验证覆盖 Windows 的 CLI 检测、私有安装、PTY 启停、路径与会话兼容性，也做过 macOS 的模拟测试。原阶段尚缺真实远端重连和部分 macOS 实机、签名与升级证据。后续结果按[macOS 兼容性](macos-compatibility.md)、[CLI 与会话](../terminal/cli/macos-cli-sessions.md)和[构建与发布](release/module.md)分别查看。

复查入口为 `npm run check:runtime-boundaries` 和[检查器用例](../../../tests/unit/runtime-boundaries.test.ts)。原始记录可在 Git `fed506c40eb46dbf8d7180ceb7c336448481341e:.agents/notes/desktop/platform-runtime-boundaries.md` 逐项复核。

## Orca 的实际工程边界

Orca 并没有消灭 `process.platform`，也不是一个覆盖所有能力的 `PlatformService`。它将高复用机制收口，再通过检查脚本和目标系统测试约束调用方；遗留分支和直接调用仍存在。

| 边界 | 固定提交中的实现 | 对 JanusX 的启示 |
| --- | --- | --- |
| 普通子进程 | 独立 `@orca/process-host` 包处理 spawn/fork、输出上限、超时、取消、Windows 参数与进程树回收；不依赖 Electron、原生 addon 或运行时 npm 依赖。桌面、CLI、daemon 和 relay 可复用同一实现。[包说明][O1]、[ProcessSpec][O2] | 检测、安装、登录、工具执行共用进程服务，保留结构化 program/args/env/cwd，避免各入口拼 shell 命令 |
| Windows 启动细节 | `resolveSpawn(spec, platform)` 固定 `windowsHide: true`、`shell: false`；识别 npm 等 `.cmd` shim 时解析实际目标，其他 `.cmd/.bat` 才走集中编码的 cmd 路径。[源码][O3] | 把既有 shim 解析和退出确认收口，不能仅给所有调用加 `shell: true` |
| GUI 启动环境 | 启动阶段有独立 shell 环境模块；探测登录 shell PATH，处理标记、超时、缓存和强制刷新；区分 Windows Path 大小写与 POSIX 路径顺序。Mac 无 SHELL 时默认 `/bin/zsh`。[源码][O4] | 环境形成后供检测、安装与启动共同使用；安装或 shell 配置变化需要明确失效机制 |
| 执行位置 | `ExecutionHostId` 区分 local、SSH、runtime；会话扫描按 environment 路由 RPC，返回记录附执行主机身份与 pairing revision。[身份][O5]、[会话扫描][O6] | 桌面宿主系统不等于命令执行系统；远端会话应在拥有文件的主机扫描，不能拿本机 HOME 代替远端 HOME |
| CLI 差异 | `TuiAgentConfig` 声明检测别名、必需命令、不可用 runtime、平台启动命令、prompt 注入与就绪信号。[配置类型][O7] | provider 行为集中配置或策略化；这不意味着安装后处理、认证和历史格式可以全变成一张静态表 |
| 路径身份 | 比较函数区分 Windows drive/UNC 与 POSIX；保留 POSIX 大小写，处理 WSL UNC 别名及 Unicode NFC。比较 key 与真实路径用途分离。[源码][O8] | 修复会话 scope 时集中定义身份语义，不能所有路径都 `toLowerCase()`；也不能机械改写真实文件名 |
| PTY 与普通进程 | PTY 所有者明确区分 `posix-pty`、`windows-conpty`、`windows-wsl`，依据实际 shell 和平台决定。[源码][O9] | 公用启动描述可以复用，PTY 输入输出、resize、退出、原生资源仍由终端驱动负责，不能强塞进普通 spawn |
| 防止重新扩散 | `check-process-host-imports` 验证公开导出、依赖边界及业务层直接 `child_process` 导入；新增直接导入失败，旧基线减少后要求删除旧条目。PR preflight 接入边界检查。[检查脚本][O10]、[PR][O11] | 需要“新增违规不允许、旧调用逐步减少”的门禁，单靠团队约定不足以守住统一入口 |
| 原生与分发 | electron-builder 集中平台资源、原生运行时和打包后验证；Mac 声明最低系统版本、entitlements、签名／公证及专用 terminal host。[配置][O12] | 代码能跑和发行包可用分别验收；不能把打包、系统权限和更新问题藏进业务层 |

测试配置也按边界划分：PR Windows job 包含真实 Windows 边界测试、打包后 PTY 原生能力与 CLI 冒烟；另有 `macos-15` 更新及登录终端相关回归。[Windows 配置][O11]、[Mac 配置][O13]。常规 unit/E2E 的许多工作在 Linux runner 上完成，不能表述为“每项测试都在三系统完整执行”。这里只核对工作流定义，没有核验这些提交的 CI 运行结果。

Orca 路径策略仍有取舍：POSIX 比较保留大小写，NFC 归一化的注释也承认会把部分字节不同的路径视为等价；它没有证明所有 APFS 卷都具有相同大小写行为。JanusX 应保守保留目标文件系统差异，并为实际访问保留原始路径。

## 异常处理与参考来源

路径规则变化时重建派生索引，保留原路径与 ID，遇到碰撞保留双方记录。远端断线时先核对会话身份和已有回执，禁止自动重放输入或安装。终止结果无法确认时保留状态以便重新核实。

下列外部源码引用固定在原调查的 Orca 提交。调查只核对了源码，运行行为与打包结果仍以 JanusX 自己的测试为准。

[O1]: https://github.com/stablyai/orca/blob/0655604bf6c299a89c05977b3f9c7aaf8b645e03/src/packages/process-host/README.md
[O2]: https://github.com/stablyai/orca/blob/0655604bf6c299a89c05977b3f9c7aaf8b645e03/src/packages/process-host/src/process-spec.ts
[O3]: https://github.com/stablyai/orca/blob/0655604bf6c299a89c05977b3f9c7aaf8b645e03/src/packages/process-host/src/spawn-resolution.ts
[O4]: https://github.com/stablyai/orca/blob/0655604bf6c299a89c05977b3f9c7aaf8b645e03/src/main/startup/shell-environment/hydrate-shell-path.ts
[O5]: https://github.com/stablyai/orca/blob/0655604bf6c299a89c05977b3f9c7aaf8b645e03/src/shared/execution-host.ts
[O6]: https://github.com/stablyai/orca/blob/0655604bf6c299a89c05977b3f9c7aaf8b645e03/src/main/ai-vault/runtime-hosts/runtime-session-scanner.ts
[O7]: https://github.com/stablyai/orca/blob/0655604bf6c299a89c05977b3f9c7aaf8b645e03/src/shared/agent-launch/catalog/tui-agent-config-types.ts
[O8]: https://github.com/stablyai/orca/blob/0655604bf6c299a89c05977b3f9c7aaf8b645e03/src/shared/cross-platform-path.ts
[O9]: https://github.com/stablyai/orca/blob/0655604bf6c299a89c05977b3f9c7aaf8b645e03/src/shared/terminal/pty/lifecycle/pty-owner-backend.ts
[O10]: https://github.com/stablyai/orca/blob/0655604bf6c299a89c05977b3f9c7aaf8b645e03/config/scripts/static-analysis/process-boundaries/check-process-host-imports.mjs
[O11]: https://github.com/stablyai/orca/blob/0655604bf6c299a89c05977b3f9c7aaf8b645e03/.github/workflows/pr.yml
[O12]: https://github.com/stablyai/orca/blob/0655604bf6c299a89c05977b3f9c7aaf8b645e03/config/electron-builder.config.cjs
[O13]: https://github.com/stablyai/orca/blob/0655604bf6c299a89c05977b3f9c7aaf8b645e03/.github/workflows/macos-updater-tests.yml
