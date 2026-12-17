---
id: terminal-cli-dsh-events
role: requirement
state: draft
progress:
  stage: active
  summary: 已有 DSH 输出解析，审批信号、会话绑定和用量映射仍缺少真实样本。
rules:
  - terminal-cli-dsh
sources:
  - path: .weave/blueprint/documents/assets/requirements-373a503e.md
    at: 补全 DSH 的结果和用量信号 · 旧版勾选 1/5
    sha256: 67e07e25c4014c1eb30cfe7b739adf663c84a4059da9641ad902bb9187339e34
inputs:
  - src/main/janus-runner/parsers/dsh-parser.ts
  - src/main/runtime-telemetry/dsh-usage.ts
  - tests/unit/agent/dsh-parser.test.ts
checks:
  ac-1:
    expect: 成功、审批、问卷及非零数值信号有脱敏真实样本和明确版本。无样本的映射保持未实现。
  ac-2:
    expect: 结束信号正确收敛状态，普通 PTY 更新不覆盖审批、输入和进程错误。无 ctx/context 的单轮用量不冒充窗口占用。
  ac-3:
    expect: 历史读取如启用，具备有界解码、坏件诊断、来源与幂等累计验证。不能把缺失数值或启动零值当作真实用量。
  ac-4:
    expect: 自动绑定如启用，使用可验证终端身份。不以 conpty pid、最新目录或时间邻近猜测会话。
  ac-5:
    expect: 真实 App 验证选择器、设置行、TUI 安装与渲染。记录实际运行的针对性及全引擎回归，不沿用原文历史通过数冒充新结果。
---
# 补全 DSH 的结果和用量信号

区分执行成功、等待批准、失败和未知。只展示能够归属于本次终端或会话的真实用量。
