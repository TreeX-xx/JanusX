---
id: terminal-scroll
role: requirement
state: confirmed
progress:
  stage: done
  summary: 已实现原生滚动和快速翻屏，支持单击、长按及松开停止。
sources:
  - path: .weave/blueprint/documents/assets/requirements-373a503e.md
    at: 原生滚动与快速翻屏 · 旧版勾选 5/6
    sha256: 67e07e25c4014c1eb30cfe7b739adf663c84a4059da9641ad902bb9187339e34
inputs:
  - src/renderer/src/components/CLITerminal.tsx
  - src/renderer/src/lib/terminal-tui-wheel.ts
  - tests/e2e/terminal-tab-performance.spec.ts
  - tests/unit/terminal-tui-wheel.test.ts
checks:
  ac-1:
    expect: 保留 CLI 原生启动模式，移除模式选择与 JanusX 会话阅读面板。普通滚轮无需先操作 island。
  ac-2:
    expect: island 上方两个按钮支持点击翻屏和按住连续滚动。松开、取消、失焦及终端切换停止，键盘激活一次。
  ac-3:
    expect: 普通缓冲按真实边界滚动，全屏优先鼠标协议、无鼠标时翻页。不伪造比例轨道，不宣称精确提交跳转。
  ac-4:
    expect: 单 pane、左右不足 240px 宽与上下小高度分屏均可操作。面板展开不改变 PTY 几何，状态和输入按 terminalId 隔离。
  ac-5:
    expect: 按钮保留同一终端实例及输入焦点，普通缓冲新输出保持阅读位置。文件 latest/history 功能继续可用。
  ac-6:
    expect: 打包 Electron 内真实 Codex／Claude 及其他 CLI 的持续长输出、原生固定输入区、草稿、复制、缩放和滚动边界通过现场验收。已有会话不静默重启。
---
# 原生滚动与快速翻屏

保留全屏 TUI、固定输入区和普通滚轮行为。文件 Island 上方提供上下翻屏，单击一次、长按连续，释放后停止。
