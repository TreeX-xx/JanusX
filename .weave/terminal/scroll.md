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
    proof:
      basis: e4613449280c82e47d499eb3d4363d111ff969e90c3e24ca64ff965c32b248c8
      method: "在独立桌面配置中从启动栏直接打开 8 个本地 Shell 并核对输出。运行 terminal-navigation.spec.ts，未展开岛时用普通滚轮向上阅读，检查旧阅读面板和模式切换控件均未出现。"
      result: pass
    expect: 保留 CLI 原生启动模式，移除模式选择与 JanusX 会话阅读面板。普通滚轮无需先操作 island。
  ac-2:
    proof:
      basis: 65ce4d87c9c291398eff86af3669227b9843ece2dcf253beb731e2c8b43cf69b
      method: "运行 terminal-navigation.spec.ts，检查单击翻屏、长按连续滚动、松开与指针取消停止。分别在失焦、切换标签、窗格、工作区及卸载时确认停止，键盘激活只翻一屏。"
      result: pass
    expect: island 上方两个按钮支持点击翻屏和按住连续滚动。松开、取消、失焦及终端切换停止，键盘激活一次。
  ac-3:
    proof:
      basis: 5bc925ae010b053edddf2e6c362fb49602870860357e8599929c2130d6062508
      method: "运行 terminal-navigation.spec.ts，检查普通缓冲底部禁用下翻、向上翻后可返回。全屏启用和关闭鼠标协议分别核对滚轮报告与翻页按键。核对 TerminalScrollControls 的两枚按钮，没有比例轨道或按提交跳转的入口。"
      result: pass
    expect: 普通缓冲按真实边界滚动，全屏优先鼠标协议、无鼠标时翻页。不伪造比例轨道，不宣称精确提交跳转。
  ac-4:
    proof:
      basis: e96f79af39815d4323cbc759fa28a900021fd5101071d14dce6c67388c801246
      method: "在 terminal-navigation.spec.ts 依次操作单终端、460 × 720 窄分屏与 500 × 570 短分屏，检查两窗格各自的滚动位置及展开、收起边界，并核对面板操作前后的终端行列数和 resize 记录。"
      result: pass
    expect: 单 pane、左右不足 240px 宽与上下小高度分屏均可操作。面板展开不改变 PTY 几何，状态和输入按 terminalId 隔离。
  ac-5:
    proof:
      basis: 8c7aa37810d75f0a217d3b9e297672f1c83031092884513998e2a2b810f65bd6
      method: "在 terminal-navigation.spec.ts 中输入草稿、翻屏并追加输出，检查终端实例、输入焦点和阅读位置。再在浅色和深色主题分别打开最新文件与历史入口，检查可收起并返回输入区。"
      result: pass
    expect: 按钮保留同一终端实例及输入焦点，普通缓冲新输出保持阅读位置。文件 latest/history 功能继续可用。
  ac-6:
    expect: 打包 Electron 内真实 Codex／Claude 及其他 CLI 的持续长输出、原生固定输入区、草稿、复制、缩放和滚动边界通过现场验收。已有会话不静默重启。
---
# 原生滚动与快速翻屏

保留全屏 TUI、固定输入区和普通滚轮行为。文件 Island 上方提供上下翻屏，单击一次、长按连续，释放后停止。
