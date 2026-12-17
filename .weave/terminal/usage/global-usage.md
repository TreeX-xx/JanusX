---
id: terminal-usage-global-usage
role: requirement
state: draft
progress:
  stage: active
  summary: 终端和全局统计已能按会话核对，DSH 的部分数值来源仍未接通。
rules:
  - terminal-usage-ledger
sources:
  - path: .weave/blueprint/documents/assets/requirements-373a503e.md
    at: 终端和全局用量对账 · 旧版勾选 5/6
    sha256: 67e07e25c4014c1eb30cfe7b739adf663c84a4059da9641ad902bb9187339e34
inputs:
  - src/renderer/src/lib/runtime-telemetry.ts
  - tests/e2e/usage-stats.spec.ts
checks:
  ac-1:
    expect: 模型声明不再误判散文，显式与宽松分支均过合理性门，真实模型 id 不受影响。
  ac-2:
    expect: 显式上下文分数具备量级门与上下界约束，散文分数被丢弃，无锚定单轮用量保持不进入窗口。
  ac-3:
    expect: 累积合并语义被单测锁定，单调累积与置信排序与会话切换行为有回归覆盖。
  ac-4:
    expect: 设置面板全局视图按终端聚合历史累计用量，支持今日与本周与本月筛选，空与缺数据可解释。
  ac-5:
    expect: dsh 成功结束与审批与数值格式在无真实样本时不落地，需求保持显式未做。
  ac-6:
    expect: 两个环形、命中与输出两线趋势和终端模型分组随终端类型与时间范围一起切换。空状态不显示缓存命中率为零。`tests/e2e/usage-stats.spec.ts` 覆盖筛选、时间范围、键盘读数和窄窗口，`tests/unit/usage-stats.test.ts` 覆盖聚合口径。
---
# 终端和全局用量对账

区分单个终端、项目与全局统计口径。相同原生会话去重，切换范围后可以通过明细追溯差异。
