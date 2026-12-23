---
id: terminal-usage-date-range
role: requirement
state: draft
progress:
  stage: done
  summary: 支持按自定义日期筛选用量并展开明细。
rules:
  - terminal-usage-ledger
sources:
  - path: .weave/blueprint/documents/assets/requirements-373a503e.md
    at: 自定义统计日期与明细 · 旧版勾选 5/5
    sha256: 67e07e25c4014c1eb30cfe7b739adf663c84a4059da9641ad902bb9187339e34
inputs:
  - src/renderer/src/lib/usage-stats.ts
  - src/renderer/src/components/UsageStatsPanel.tsx
  - tests/unit/usage-stats.test.ts
checks:
  ac-1:
    expect: 自定义起止日期可选择并驱动聚合，非法区间被拒绝并提示，三预设行为不变。`tests/unit/usage-stats.test.ts` 覆盖起止边界与分桶，`tests/e2e/usage-stats.spec.ts` 覆盖日期切换与空状态。
  ac-2:
    expect: 汇总区与底部分组展示输入与输出拆分，数值与 `aggregateUsageStats` 的 `inputTokens/outputTokens` 一致，缓存命中率口径不变。
  ac-3:
    expect: 切换终端类型与时间范围时环形与曲线具备过渡效果，`prefers-reduced-motion` 下为即时切换，键盘聚焦读数与悬停行为不变。
  ac-4:
    expect: DSH 在自定义区间与明细列中无真实用量时显示未知，不显示 0 或 0%，不参与输出合计的虚假拉低。
  ac-5:
    expect: 汇总区减少重复展示，输入输出并排且配色与比例条一致。浅深色主题下终端类型可区分，480px 与 1000px 窗口下布局紧凑且无横向溢出。
---
# 自定义统计日期与明细

按用户选择的日期范围重新汇总，保持汇总、明细和筛选条件一致。
