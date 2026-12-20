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
      basis: 3d5881a1999da64e0bccc16879cfa87c352d88488322f7130369160c60cda33a
      method: "用工作台纯对话样例启动 12 个会话，点「切换用量面板」，核对区域名称为「用量」。再用 terminal-usage.spec.ts 的 480 × 720 中文终端检查同名面板与卡片。"
      result: pass
    expect: 底部统计面板称为“用量”，单纯对话场景名称一致。
  ac-2:
    proof:
      basis: 86ecb3c957ea7200f6c0f3126d31c2ff3c29fb72a9175fe4b318aa48bad895a5
      method: "用 terminal-usage.spec.ts 和 runtime-drawer-overlay.spec.ts 单击一次用量入口，核对上下文、命中率、读写和输入输出，确认没有额外对话框。在 workbench-performance.spec.ts 收起再开后，原卡片仍展开，用量从 12,500 更新为 13,600。"
      result: pass
    expect: 打开面板即可看到主要统计内容，不再通过二次点击进入详情界面。
  ac-3:
    proof:
      basis: c13eb00bfdc86d32d19ac591aa3d8c623e971dc2828e046bdbff60190f6c593c
      method: "在 terminal-usage.spec.ts 固定时钟，卡片从 0:01:05 推进到 0:01:15，写入退出码再前进 20 秒仍为 0:01:15。中文窄窗显示运行时间且无更新时间。另在 Electron 中逐一核对 40 张卡片的计时，关闭面板后每秒计时器数归零。"
      result: pass
    expect: 原“更新时间”位置调整为“运行时间”，实际数值与明确后的计时口径一致。
  ac-4:
    proof:
      basis: 92aa54361c9f025a521ece46cd2fae91622d68fc13937f4d411edf8e00e90fc7
      method: "在 terminal-usage.spec.ts 分别打开英文用量面板和 480 × 720 中文面板，检查主要数值可读且未显示 Telemetry status 或遥测状态。另展开明细，检查双栏卡片中没有遥测诊断分区。"
      result: pass
    expect: 面板中不再展示“遥测状态”分区及其内部诊断信息。
  ac-5:
    proof:
      basis: 5aa1c87e1a09baf7cc67af77c466dda32bea7fd6aef978be92f21cb7557866ac
      method: "通过 terminal-usage.spec.ts 核对卡片和悬浮提示同为 43.2%，零命中显示 0.0%，缺失时显示短横线。核对中文标签及会话累计值，运行 usage-stats.test.ts 检查 cacheSplitFor 的分母、零值与无数据路径。"
      result: pass
    expect: 卡片与悬浮提示的缓存命中率为会话累计口径，公式与设置页统计同源（`cacheSplitFor`）。标签为“缓存命中率”，不声明“最近”。缺字段显示“–”，明确零命中显示 `0.0%`。
---
# 底部直接查看用量

打开底部用量面板即展示当前范围的统计内容，保留必要的筛选与明细入口。
