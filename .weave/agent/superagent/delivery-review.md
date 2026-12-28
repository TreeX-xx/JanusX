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
      basis: 24849f9fcf927623e0cebb41b5cb0010c2d2044d11e729744349c2698898198c
      method: "superagent-worker-mcp、superagent-store 和 superagent-delivery-review 实测报告校验、当前来源和派工版本、调度收尾后单次无工具复核。desktop-superagent 核对普通报告通过和缺少交付物两种结论。"
      result: pass
    expect: 提交时校验报告格式、执行身份与派工版本。普通工作交付后，仅用当前要求和报告做一次轻量内容检查，不调用工作区工具，不强制提供产物。检查是否切题、有具体结果、有明显矛盾或缺少用户明确要求的交付。
  limits:
    proof:
      basis: 28fc2f43a982b9034d3390adcfb77466ae403162b3d80f710cdf3c28474826d5
      method: "superagent-delivery-review 验证含未实测说明的只读分析和缺少要求的报告。superagent-work-ui、superagent-board 与 desktop-superagent 核对需要补充时显示原因与建议，原报告保留且不派工。"
      result: pass
    expect: 只读分析给出具体结论且说明未做额外实测，可以正常完成。保留限制说明。内容明显遗漏或矛盾时提示需要补充，并指出原因，不自动重新派工。
  unavailable:
    proof:
      basis: 8b3512bd40cb4326d9ca6b1780f32f315188a763abf4728ede16b495e117789c
      method: "superagent-delivery-review 验证提供方异常、超时和无效复核结果不触发返工。superagent-board 区分复核不可用和真实失败，superagent-advice 验证复核不可用不会产生遗漏建议。"
      result: pass
    expect: 模型不可用、超时、无有效结论时保留已交付和原报告，复核异常留在详情。不计入等你处理，不触发 Worker 重跑，不虚报独立验证通过。旧记录中复核器未返回结论的情况按同一规则展示。
  deep:
    proof:
      basis: 01a2fca768b2aa11c907d63c30bb6424824f3e4be945331a5cc08ee3f14072a3
      method: "superagent-delivery-review 覆盖用户明确要求独立核实、普通测试、否定语句和过期执行。desktop-superagent 用本机 Codex 和本地模拟模型验证并行交付齐备后才启动独立验收，私有建议未传入下游。"
      result: pass
    expect: 用户明确要求独立核实证据时保留深度复核。指定独立验收步骤的编排沿用其依赖和放行条件。轻量检查不充当独立证据，旧报告或迟到的复核不能覆盖新要求。
---
# Worker 轻量交付验收与独立复核

2026-12-22 确认普通任务由 Worker 负责实际执行和必要检查，SuperAgent 快速审阅交付报告。判断以本轮用户实际要求为准，不把协调者的建议升级为必做项。用户明确要求的实测未做时，应说明具体缺口。格式错误在提交时反馈，模型复核故障与执行中断、检查失败分别呈现。
