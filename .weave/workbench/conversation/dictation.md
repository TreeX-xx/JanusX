---
id: workbench-conversation-dictation
role: decision
state: confirmed
inputs:
  - resources/macos/Dictation.swift
  - scripts/build-dictation.mjs
  - src/main/ipc/dictation.ts
  - src/shared/ipc/dictation.ts
  - src/renderer/src/components/DictationButton.tsx
  - src/renderer/src/components/DictationButton.module.css
  - src/renderer/src/components/AgentComposer.tsx
  - src/renderer/src/components/ConversationSideChat.tsx
  - src/renderer/src/components/janus/JanusQuickAsk.tsx
  - src/renderer/src/components/janus/JanusChat.tsx
  - src/renderer/src/components/janus/RoundtableComposer.tsx
  - tests/e2e/dictation.spec.ts
---
# 用语音补充草稿

听写覆盖主会话、侧聊、Janus 对话、快捷提问与圆桌。语音在本机处理。Mac 使用系统听写，语言随界面选择简体中文或美国英语，缺少模型时提示检查系统设置。[Windows x64 离线听写](windows-dictation.md)按需下载引擎和中英双语模型，可在通用设置中删除。

点按麦克风开始听写，无需长按。准备期间再次点按可取消启动。输入框原位切换为听写模式，收起常规工具栏，在原选区实时展示识别文字，底部显示计时、录音状态、取消、停止与发送按钮。描边和阴影沿用会话焦点色，光标沿用正文色，避免主题强调色改变听写外观。再次点按停止按钮或按回车结束，按原选区插入草稿。输入框内也可用 ⌘⇧D（Mac）或 Ctrl+Shift+D（Windows）切换听写。预览不修改草稿，插入后可继续编辑或撤销。

点按上箭头结束听写并发送。等待本机最终转写写入原选区后，沿用当前输入框的发送或排队操作，提交包含原有文字的完整草稿。准备和收尾期间禁用发送。点按 ×、按 Esc 或切换会话取消听写，迟到的结果不再提交。识别失败、空结果或草稿变动时不发送。单次录音最长三分钟。

开发和打包时编译 Swift 辅助程序。macOS 26 及以上优先使用已安装的 DictationTranscriber 或 SpeechTranscriber，兼容路径仅在支持设备端识别时使用 SFSpeechRecognizer。主进程检查请求来自主窗口并管理麦克风授权与进程退出。

本机中文合成音频已验证流式预览与最终转写。浏览器模拟测试覆盖两次点按、准备期间取消、输入框内选区预览、确认与撤销、切换工作区、焦点配色、只在明确点按发送后提交一次、收尾时取消和空结果保护。主会话、侧聊、Janus 对话、快捷提问和圆桌均已通过模拟转写验证。真人麦克风、旧版 macOS 和签名安装包仍待实测。
