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
  - tests/e2e/dictation.spec.ts
---
# 用语音补充草稿

首版采用 Mac 原生本机听写，覆盖主会话、侧聊、Janus 对话、快捷提问与圆桌。OpenAI 转写和 Windows 方案暂缓。语音始终在本机处理，语言随界面选择简体中文或美国英语。缺少本机模型时提示用户检查系统听写设置。

点按麦克风开始听写，无需长按。准备期间再次点按可取消启动。输入框原位切换为听写模式，收起发送和模型控件，在原选区实时展示识别文字，底部显示计时、录音状态和停止按钮。描边和阴影沿用会话焦点色，光标沿用正文色，避免主题强调色改变听写外观。再次点按停止按钮或按回车结束，按原选区插入草稿。输入框内也可用 ⌘⇧D 切换听写。预览不修改草稿，支持编辑、撤销和主动发送。Esc 和切换会话取消听写，草稿变动后保留原文。单次录音最长三分钟。

开发和打包时编译 Swift 辅助程序。macOS 26 及以上优先使用已安装的 DictationTranscriber 或 SpeechTranscriber，兼容路径仅在支持设备端识别时使用 SFSpeechRecognizer。主进程检查请求来自主窗口并管理麦克风授权与进程退出。

本机中文合成音频已验证流式预览与最终转写。浏览器模拟测试覆盖两次点按、准备期间取消、输入框内选区预览、确认与撤销、切换工作区、不自动发送和焦点配色。真人麦克风、旧版 macOS 和签名安装包仍待实测。
