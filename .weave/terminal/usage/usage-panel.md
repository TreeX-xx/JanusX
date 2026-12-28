---
id: terminal-usage-usage-panel
role: requirement
state: confirmed
progress:
  stage: done
  summary: 可从底部直接打开终端用量面板，查看当前会话数据。
rules:
  - terminal-usage-ledger
sources:
  - path: .weave/blueprint/documents/assets/requirements-373a503e.md
    at: 底部直接查看用量 · 旧版勾选 5/5
    sha256: 67e07e25c4014c1eb30cfe7b739adf663c84a4059da9641ad902bb9187339e34
inputs:
  - src/renderer/src/lib/usage-stats.ts
  - src/renderer/src/components/TerminalArea.tsx
  - tests/e2e/terminal-usage.spec.ts
checks:
  ac-1:
    proof:
      basis: bb3f4d8caeda47acb1879a3e27d3212a53783b9731d0041474d6a242ac9fef97
      method: "运行 workbench-performance.spec.ts 的 12 会话运行指示器测试和 terminal-usage.spec.ts 的 480 × 720 中文测试，确认「切换用量面板」打开名为「用量」的区域。"
      result: pass
    expect: 底部统计面板称为“用量”，单纯对话场景名称一致。
  ac-2:
    proof:
      basis: 72ad1014de189d68e12865709a66b4c46d91fd4ce7886bffebf609df2f4a8d7c
      method: "运行 terminal-usage.spec.ts 验证单击一次即显示上下文、命中率、读写和输入输出，点击缓存读取不打开对话框。workbench-performance.spec.ts 验证收起再开后保留展开状态和更新后的读数。"
      result: pass
    expect: 打开面板即可看到主要统计内容，不再通过二次点击进入详情界面。
  ac-3:
    proof:
      basis: f4c26a1e3572994713b5093043c1aa978230e0be17acd4ece5ef65ea23bfc7b0
      method: "在 terminal-usage.spec.ts 固定时钟，卡片从 0:01:05 到 0:01:15，退出后再推进 20 秒仍为 0:01:15。中文窄窗显示运行时间且无更新时间。"
      result: pass
    expect: 原“更新时间”位置调整为“运行时间”，实际数值与明确后的计时口径一致。
  ac-4:
    proof:
      basis: 5b41032fb43991ad0d9840a4a6e48006c97e9472b17560dec78c62c2a5a02299
      method: "运行 terminal-usage.spec.ts，在英文用量面板和 480 × 720 中文面板核对主要统计数值，确认不显示 Telemetry status 或遥测状态。"
      result: pass
    expect: 面板中不再展示“遥测状态”分区及其内部诊断信息。
  ac-5:
    proof:
      basis: f9b832da4c8ebef02b24169a6c1f578d4088b9434e7080d511f807a57f817ad7
      method: "运行 terminal-usage.spec.ts 核对卡片和悬浮提示同为 43.2%，零命中显示 0.0%，缺失显示短横线。运行 usage-stats.test.ts 核对 cacheSplitFor 分母、零值与缺失数据。"
      result: pass
    expect: 卡片与悬浮提示的缓存命中率为会话累计口径，公式与设置页统计同源（`cacheSplitFor`）。标签为“缓存命中率”，不声明“最近”。缺字段显示“–”，明确零命中显示 `0.0%`。
---
# 底部直接查看用量

打开底部用量面板即展示当前范围的统计内容，保留必要的筛选与明细入口。
