---
id: workbench-conversation-windows-dictation
role: decision
state: confirmed
inputs:
  - scripts/windows-dictation.ts
  - electron.vite.config.ts
  - src/main/dictation/Dictation.cs
  - src/main/dictation/windows-release.json
  - src/main/dictation/windows.ts
  - src/main/ipc/dictation.ts
  - src/shared/ipc/dictation.ts
  - src/preload/index.ts
  - src/renderer/src/components/DictationButton.tsx
  - src/renderer/src/components/WindowsDictation.tsx
  - src/renderer/src/components/GeneralSettingsPanel.tsx
  - tests/unit/windows-dictation.test.ts
  - tests/e2e/dictation.spec.ts
---
# Windows 离线听写

Windows x64 的对话输入框默认显示麦克风按钮，无需先到设置中启用。未安装组件时，点击麦克风或在输入框按 Ctrl+Shift+D 会弹出“下载并安装离线听写组件？”并显示下载来源和大小。用户点“下载并启用”后才联网。取消后可以再次点击麦克风安装。安装完成后点“开始听写”才打开麦克风，以后点击麦克风即可直接听写。

听写时无需切换语言，按 Enter 插入草稿，Esc 取消。发送、撤销和选区预览沿用[输入框的听写交互](dictation.md)。中文输入法组词期间不拦截快捷键。

在“设置 → 通用”中也能安装或删除组件。删除释放约 193 MB，不影响草稿。使用同一用户配置目录升级 JanusX 时，校验通过的组件可以复用。安装版、便携版和开发版的配置目录相互独立。

## 安装与更新

- Windows x64 构建机通过 .NET Framework 的 csc.exe 编译约 10 KB 的 `janus-dictation.exe`。编译引用的两个托管程序集从 NuGet 下载，校验后保留在构建缓存。Vite 只输出辅助程序，识别运行库和模型不进入应用包。
- [下载清单](../../../src/main/dictation/windows-release.json)固定 NuGet 的 NAudio 1.10.0、sherpa-onnx 2.0.4 及 Windows x64 运行库，以及 GitHub 上的 [X-ASR 480 ms 双语流式模型](https://k2-fsa.github.io/sherpa/onnx/x-asr/index.html)（INT8，带标点）。四个官方压缩包合计约 145 MB。更新版本时同步核对来源、许可、体积和校验值。
- 主进程限定主窗口和已知操作，下载到 `userData/janusx/components/windows-dictation/pending`。逐包核对长度和 SHA-256，用系统 tar.exe 只提取指定文件，复核每个文件，再将完整目录改名为 `current`。下载失败或取消时清理临时文件，重试会重新下载。录音时不能删除或重新安装。
- 每次启动识别前校验本机文件，按需同步应用包内的辅助程序。组件损坏时提示重新安装，不会静默下载或切换到在线识别。

## 录音与转写

主进程限制同时只能有一个听写会话。辅助程序打开默认麦克风，按 16 kHz 单声道、40 ms 一帧送入本机 CPU 识别。标准输出只向父进程发送 UTF-8 JSON。麦克风打开后报告 `recording`，`preview` 合并已确认片段和当前片段。停顿只确认片段，停止时关闭标准输入，排空采音缓冲并补静音，最后返回 `final` 或 `error`。取消时主进程终止辅助程序并忽略迟到的结果。单次最长三分钟。

听写程序不保存录音，不向诊断日志写入转写内容。预览只在本机显示。用户明确发送后，文字随完整草稿进入当前对话。

## 选型依据

系统桌面识别器不需要下载额外模型，但本机只有中文引擎，中英混说的技术词错误较多。单线程对比中，480 ms 版比 160 ms 版预览更新慢，但收尾更快，处理同一组样本的 CPU 时间更少。保留一个双语模型即可覆盖日常输入。项目名和命令建议在发送前核对。

## Windows 本机试验（2026-12-19）

Windows 11 专业版 x64（10.0.26300），系统语言 zh-CN，i5-14400，32 GB 内存。用 Windows PowerShell 5.1 x64 枚举引擎，独立 C# 程序分别调用 DictationGrammar 与 sherpa-onnx 2.0.4。用慧慧和 Zira 合成同一组 16 kHz 单声道 WAV，另测停顿、句尾截断和静音。结果只代表这组样本。

| 记录项 | 实测结果 |
| --- | --- |
| 系统引擎 | 只有 MS-2052-80-DESK（zh-CN），无 en-US。能预览和续写，两条英文都转成中文，Electron 被听成“这个厂”。 |
| 双语模型 | 两条中文和两条英文忽略标点及大小写后均正确。长停顿后仍有后句，紧贴末字停止保留了“星期五”，5 秒静音为空。混说时能识别 Electron 和 npm run test，但 JanusX 有时变成 Genis X，Git status 有时变成 get status，标点不稳定。 |
| 实时回放 | CPU 单线程，40 ms 一帧。六段有声短样本从开始送音到首次预览为 0.69–1.18 秒，补静音并取最终结果用时 63–104 ms。160 ms 版同组分别为 0.83–1.15 秒和 136–171 ms。 |
| 无网络权限的进程 | 未断开整机网络。零能力 AppContainer 内，480 ms 版新进程加载模型约 1.74 秒，按原速连续处理 180 秒拼接音频，预览更新 157 次，收尾 62 ms，末句完整。进程 CPU 时间 12.6 秒，峰值工作集约 280 MiB。相同隔离下 SAPI 枚举不到中文引擎。 |
| 网络与异常 | 普通进程约 40 秒回放中，436 次采样未发现该识别进程的 TCP 或 UDP 端点，仍需核验服务及短连接。缺模型时返回明确错误，未切到在线识别。 |
| 输入与交互 | 只有 ToDesk 虚拟麦克风，能打开、停止、重开和取消，采样接近静音。独立试用窗口验证了示例转写和取消恢复。 |

测试使用 [2026-06-05 模型包](https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-x-asr-480ms-streaming-zipformer-transducer-zh-en-punct-int8-2026-06-05.tar.bz2)，下载约 134 MB。已对照发布页校验 SHA-256 `fa5f63d618e5a01526e275a358bb7772e403f84808a4769fba52cffd8160bf74`。

## 接入验证与复测

- 本机 Electron 测试使用独立配置目录，实际下载、校验、安装，验证虚拟麦克风启动、录音中拒绝删除、停止、取消及删除后恢复未安装状态。辅助程序在无网络权限的 AppContainer 中用 WAV 复测了停顿、句尾和静音。
- `tests/unit/windows-dictation.test.ts` 检查损坏、并发、取消、清理和升级复用。`tests/e2e/dictation.spec.ts` 用模拟转写检查首次确认、取消下载、Windows 快捷键、输入法保护、删除和原有输入体验。
- 构建后检查 Windows 解包目录和 `app.asar`。应有 `out/main/janus-dictation.exe`，不应有下载清单中的 DLL 和 ONNX 模型。安装组件后可在 `current` 目录运行 `janus-dictation.exe --wav <绝对路径>` 复测 16 kHz 16 位单声道 PCM 测试音频。此命令向控制台打印转写文本，仅用公开或合成样本。
- 实体麦克风、蓝牙切换、权限拒绝、拔出设备、整机断网冷启动及正式安装版与便携版仍需真机复测。
