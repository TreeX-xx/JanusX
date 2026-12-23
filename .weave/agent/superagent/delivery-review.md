---
progress:
  stage: done
  summary: "普通交付默认做一次轻量报告检查。遗漏明确要求时可定向补充，复核异常保留已交付。用原对话只读回放和隔离桌面测试确认独立验收仍按依赖运行。"
id: agent-superagent-delivery-review
role: requirement
state: confirmed
rules:
  - agent-superagent-dependencies
inputs:
  - src/main/janus/superagent/delivery-review.ts
  - src/main/llm/chat-orchestrator.ts
  - src/renderer/src/components/janus/workerBoard.ts
  - src/renderer/src/components/janus/WorkerTile.tsx
  - src/renderer/src/components/janus/WorkerRecovery.tsx
  - src/renderer/src/components/janus/SuperAgentWork.tsx
  - src/renderer/src/components/janus/useJanusChat.ts
  - vendor/janus-agent/manifest.json
  - tests/unit/superagent-delivery-review.test.ts
  - src/renderer/src/components/janus/deliveryStatus.ts
  - vendor/janus-agent/superagent-delivery-review.patch
  - tests/e2e/desktop-superagent.spec.ts
checks:
  report:
    proof:
      basis: 63159f8bd466710b8b62029aaec1d19437f4a779aafc34168862e82c1138bf9d
      method: "superagent-delivery-review 单测覆盖执行身份、输入范围、仅一次无工具调用及非法结论。desktop-superagent 的长指令用例经本地模拟模型写入 report_passed，证据和缺陷列表均为空。"
      result: pass
    expect: 提交时校验报告格式、执行身份与派工版本。普通工作交付后，仅用当前要求和报告做一次轻量内容检查，不调用工作区工具，不强制提供产物。检查是否切题、有具体结果、有明显矛盾或缺少用户明确要求的交付。
  limits:
    proof:
      basis: 8451b42f2e86d299d85fb2d18b3994962457f36c6b7c3a78d1108612ed37e188
      method: "通过真实存储和复核队列提交无附件、含未实测说明的分析报告，模拟通过与要求补充两种结论。确认保留报告、不触发自动修复。界面检查缺口原因及原卡补充按钮。"
      result: pass
    expect: 只读分析给出具体结论且说明未做额外实测，可以正常完成。保留限制说明。内容明显遗漏或矛盾时提示需要补充，并指出原因，不自动重新派工。
  unavailable:
    proof:
      basis: c25c3b30bf41bc70db9c5ceafab983cac88121c0b7cde853c138159d6c416bfd
      method: "单测模拟提供方错误、超时、非 JSON 和冒充独立通过的响应，确认无重试。只读回放旧对话的两份空判定，均显示已交付，等你处理为零。另测真实失败和有证据缺口仍需处理。"
      result: pass
    expect: 模型不可用、超时、无有效结论时保留已交付和原报告，复核异常留在详情。不计入等你处理，不触发 Worker 重跑，不虚报独立验证通过。旧记录中复核器未返回结论的情况按同一规则展示。
  deep:
    proof:
      basis: e7cfa6bab693c6dbc4f5f1056f3764414c1501dec4e0e60a57a30ecf2b2686e0
      method: "单测检查独立核实、否定语句及旧结论迟到时的版本保护。桌面端启动两名并行 Worker，验证必须等两份交付才启动独立验收步骤。测试使用隔离目录和本地模拟模型。"
      result: pass
    expect: 用户明确要求独立核实证据时保留深度复核。指定独立验收步骤的编排沿用其依赖和放行条件。轻量检查不充当独立证据，旧报告或迟到的复核不能覆盖新要求。
---
# Worker 轻量交付验收与独立复核

2026-12-22 确认普通任务由 Worker 负责实际执行和必要检查，SuperAgent 快速审阅交付报告。判断以本轮用户实际要求为准，不把协调者的建议升级为必做项。用户明确要求的实测未做时，应说明具体缺口。格式错误在提交时反馈，模型复核故障与执行中断、检查失败分别呈现。
