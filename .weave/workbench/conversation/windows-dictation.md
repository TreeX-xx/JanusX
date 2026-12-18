---
id: workbench-conversation-windows-dictation
role: idea
state: draft
---
# Windows 离线听写开发方案

**下一步是在 Windows x64 开发机上做断网识别实验。** 先验证系统能否听懂中文和夹杂英文的开发用语，再决定使用哪个引擎。当前只记录方案，尚未实现或验证 Windows 听写。Mac 继续沿用[现有听写设计](dictation.md)。

**离线是底线。** 准备好语言组件或模型后，断网冷启动、录音、预览和最终转写都要能完成。音频只在本机处理，默认不保存录音，不把音频或转写内容写入诊断日志。缺少组件时给出明确提示，不能自动切换到在线服务。若需下载模型，应在录音前说明大小和来源，由用户主动安装。转写只进入草稿，发送由用户决定。

## 在 Windows 开发机上从这里开始

1. 拉取包含 Mac 听写实现的版本，确认有 `src/shared/ipc/dictation.ts`、`src/main/ipc/dictation.ts` 和 `src/renderer/src/components/DictationButton.tsx`。若缺失，先核对分支与提交。记录 Windows 版本、系统语言、CPU、麦克风和已安装的语音包。
2. 在 **64 位 Windows PowerShell 5.1** 中运行以下命令，列出当前进程可见的桌面识别引擎。记录 `zh-CN` 和 `en-US` 是否存在。显示语言、输入法或系统语音键入可用，都不能证明本机有对应的听写引擎。

```powershell
Add-Type -AssemblyName System.Speech
[System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers() |
    Select-Object Id, Culture, Description
```

3. 先写独立 C# 小程序，用指定语言的本地识别器加载 `DictationGrammar`。关闭系统在线语音识别并断网，冷启动程序，先用同一批 WAV 文件测试，再用真人麦克风连续说话。检查是否有中间结果、停顿后是否继续、主动停止时是否漏掉最后几个字。能枚举引擎只代表已安装。
4. 恢复联网后复测，检查辅助进程与识别服务的网络活动，核对引擎的数据处理说明。断网成功只能证明不依赖网络。确认联网时也不会上传音频，才考虑接入 JanusX。

## 如何选择引擎

| 候选 | 取舍与下一步 |
| --- | --- |
| [System.Speech / SAPI](https://learn.microsoft.com/en-us/dotnet/api/system.speech.recognition.speechrecognitionengine) | 首先验证。优点是可能无需分发模型。若常用系统缺少可用的本地引擎、无法确认隐私行为或中英混说质量差，就用同一批样本评估下一个方案。 |
| [sherpa-onnx 中英双语流式模型](https://k2-fsa.github.io/sherpa/onnx/pretrained_models/online-transducer/zipformer-transducer-models.html) | 本地备选。比较普通 CPU 上的速度、准确度、标点、内存和模型体积。分发前核对具体模型和运行库许可，固定版本并校验文件哈希。 |
| [Windows AI Speech Recognition](https://learn.microsoft.com/zh-cn/windows/ai/apis/speech-recognition) | 支持本机流式识别。调研时仍属实验性 API，要求 Windows 11 24H2 或更高版本。正式可用后再核对中文、硬件、应用包身份和现有安装方式。 |

排除模拟 [Win + H](https://support.microsoft.com/zh-cn/accessibility/windows/use-voice-typing-to-talk-instead-of-type-on-your-pc)，它依赖在线服务并直接写入焦点输入框。[Windows.Media.SpeechRecognition 的自由听写](https://learn.microsoft.com/en-us/windows/apps/develop/input/specify-the-speech-recognizer-language)也由在线服务处理，本地命令词识别无法覆盖任意草稿。

## 接入现有听写流程

沿用 Electron 主进程管理单次听写、独立进程处理音频、输入框负责预览与插入的设计。先接入实测合适的一种引擎，保留现有 Mac 路径。

| 工程入口 | 拟做的改动 |
| --- | --- |
| `resources/windows/Dictation/`（拟新增） | 编译为 `janus-dictation.exe`。语言沿用界面对应的 `zh-CN` 或 `en-US`。麦克风启动成功后才报告录音。 |
| `src/main/ipc/dictation.ts`、`src/shared/ipc/dictation.ts` | 复用会话 ID、主窗口来源与焦点检查、单会话限制和超时清理。分开处理两端的权限与程序路径。Windows 需区分无设备、麦克风访问被禁和缺少本地引擎。 |
| `src/preload/index.ts`、`src/renderer/src/components/DictationButton.tsx` | 接通 Windows 入口，补齐中英文提示。拟用输入框内的 `Ctrl+Shift+D`，先检查快捷键冲突，中文输入法组词期间不拦截按键。 |
| `scripts/build-dictation.mjs`、`electron-builder.yml` | 编译并打包 Windows x64 辅助程序及运行依赖，分别验证 NSIS 安装版与便携版。确认未安装开发工具的机器也能运行。 |

**进程通信。** 渲染层沿用 `start / stop / cancel`。主进程启动辅助程序时传入语言，通过标准输出逐行读取 UTF-8 JSON，并按当前会话 ID 转发。辅助程序按顺序发出 `recording`、零到多次 `preview`，最后只发一次 `final` 或 `error`。

**防止丢字和重复。** 将已确认的多段文字和当前临时片段拼成完整预览。停顿只确认片段。主进程收到停止请求后关闭标准输入，辅助程序停止采音，等待尾句识别结束再输出全文。取消时立即废弃该会话、释放麦克风并忽略迟到结果。父进程退出后不得继续录音。

## 真机试验与回归清单

每种引擎使用同一批音频，至少包含中文、英文、中英混说和带长停顿的多句语音。例如“帮我检查 JanusX 的 Electron 主进程，再跑一下 npm run test”。保留原句作对照，重点看技术词、标点、重复和漏字。

| 记录项 | 实测结果 |
| --- | --- |
| Windows 版本、硬件、引擎与模型版本、语言包 | 待测 |
| 断网冷启动、联网数据流向、缺少模型时的行为 | 待测 |
| 首字出现耗时、停止到出全文耗时、三分钟连续识别表现 | 待测 |
| 中文、英文和混合语句的识别错误，CPU 与内存占用 | 待测 |
| 引擎选择、选择依据、仍受限的环境 | 待定 |

- **输入体验**　覆盖主会话、侧聊、Janus 对话、快捷提问和圆桌。点击开始，原选区实时预览，草稿保持不变。再次点击或按 Enter 只插入一次，支持 Ctrl+Z 撤销，绝不自动发送。
- **中断恢复**　准备期间再次点击、Esc、切换会话或工作区均取消。草稿已变时保留新内容。三分钟到时正常收尾。检查无语音、权限拒绝、设备拔出、辅助程序崩溃及退出后能否重新录音。
- **验证分工**　扩展 `tests/e2e/dictation.spec.ts` 覆盖 Windows 快捷键、取消和迟到结果。Windows CI 可验证构建、打包与可用的文件输入测试。真人麦克风、蓝牙耳机切换、语言包和联网行为由 Windows 真机验证。选型后在本页补充测试环境、结果和决定依据。
