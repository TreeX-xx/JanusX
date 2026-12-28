---
id: terminal-usage-single-source
role: requirement
state: confirmed
progress:
  stage: done
  summary: 终端上下文和统计视图共用用量来源，避免同一会话重复计数。
rules:
  - terminal-usage-ledger
sources:
  - path: .weave/blueprint/documents/assets/requirements-373a503e.md
    at: 统一终端上下文和用量来源 · 旧版勾选 7/7
    sha256: 67e07e25c4014c1eb30cfe7b739adf663c84a4059da9641ad902bb9187339e34
inputs:
  - src/renderer/src/lib/runtime-telemetry.ts
  - src/main/runtime-telemetry/history.ts
  - tests/unit/usage-heatmap.test.ts
checks:
  ac-1:
    proof:
      basis: befcdce13fe72f3b1b6d1936039f9c7d897c03ae892d7b1638f2b41b6f13b25a
      method: "用 runtime-telemetry-attribution、history、accounting 与 usage-stats 测试核对会话归属、上下文与累计消耗。Windows 原生 Claude 连接本地夹具，核对含标点目录中的模型与输入占用。用 terminal-usage.spec.ts 验证未知窗口展示已用量、收到上限后显示比例。核查 services/usage.ts 通过 listUsageLedger 读取账本。"
      result: pass
    expect: 运行数值统一由 history 会话源适配层提供。统计不读终端 store 快照。上下文、容量和消耗各自保持语义及来源标记，不要求同数。
  ac-2:
    expect: 稳定累计与事件观测分别测试重复采集、首样本基线、恢复续算、计数回落、fork/重放、缺字段和换模型。Claude 超过头尾窗口、Pi 放弃分支均不漏算或重算真实消耗。
  ac-3:
    expect: PTY 数字采集入口及无消费方的解析函数移除。DSH 回合状态、无头 Agent 解析、模型容量解析与有效合并投影回归通过。
  ac-4:
    expect: Janus/DSH 缺少原生用量时显示未知，启动零值不入账。降级范围、真实样本和扩展完成条件明确。
  ac-5:
    expect: 趋势图按可靠事件时间或采集确认时间展示新增量，覆盖跨日和离线场景，不把累计快照或首样本历史量伪装成单桶真实消耗。时间口径保留在开发文档，界面不展示该说明。
  ac-6:
    expect: 关闭终端和 renderer 卸载不丢账。重启、写盘失败、损坏数据与提交中断可诊断，基线/游标和增量原子恢复不重账。轮询与 hook 并发、异步换绑/退出不接受旧结果。
  ac-7:
    expect: 账本范围查询有界。现有类型、日期、输入输出、键盘读数与窄窗口行为回归通过。零缓存与未知缓存区别可见，模型归属不猜测。
---
# 统一终端上下文和用量来源

模型、上下文与用量从原生会话文件或数据库读取。并发运行时先证明会话归属，再将数字投影到对应终端。
