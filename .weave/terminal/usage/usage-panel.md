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
    expect: 底部统计面板称为“用量”，单纯对话场景名称一致。
  ac-2:
    expect: 打开面板即可看到主要统计内容，不再通过二次点击进入详情界面。
  ac-3:
    expect: 原“更新时间”位置调整为“运行时间”，实际数值与明确后的计时口径一致。
  ac-4:
    expect: 面板中不再展示“遥测状态”分区及其内部诊断信息。
  ac-5:
    expect: 卡片与悬浮提示的缓存命中率为会话累计口径，公式与设置页统计同源（`cacheSplitFor`）。标签为“缓存命中率”，不声明“最近”。缺字段显示“–”，明确零命中显示 `0.0%`。
---
# 底部直接查看用量

打开底部用量面板即展示当前范围的统计内容，保留必要的筛选与明细入口。
