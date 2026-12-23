---
id: terminal-usage-filter-transition
role: requirement
state: confirmed
progress:
  stage: done
  summary: 切换统计范围时保留面板布局，更新完成后替换数据。
rules:
  - terminal-usage-ledger
sources:
  - path: .weave/blueprint/documents/assets/requirements-373a503e.md
    at: 切换统计筛选时保持界面稳定 · 旧版勾选 4/4
    sha256: 67e07e25c4014c1eb30cfe7b739adf663c84a4059da9641ad902bb9187339e34
inputs:
  - tests/e2e/usage-stats.spec.ts
checks:
  ac-1:
    expect: 切换终端类型与时间范围时面板不清空，上一份数据保持可见直至新数据到达。`tests/e2e/usage-stats.spec.ts` 补充或改用不依赖空态闪烁的断言。
  ac-2:
    expect: 刷新指示在 `prefers-reduced-motion` 下为即时样式，布局无位移。深浅主题下可见且不引入新色块（遵循既有发丝线/透明度语言）。
  ac-3:
    expect: 新筛选确认为空、查询失败两种路径都有明确定义的行为（空态文案/错误提示），不与加载中混淆。
  ac-4:
    expect: 单测覆盖查询键变化不清空、周期 `now` 触发不闪烁的状态机。
---
# 切换统计筛选时保持界面稳定

旧结果与正在加载的新范围明确区分，只有最新请求可以更新当前结果。空数据和加载失败分别提示。
