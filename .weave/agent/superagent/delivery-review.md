---
progress:
  stage: done
  summary: "普通任务按 Worker 自报结果交付，独立验收按需触发。已通过定向单元、集成、浏览器和隔离桌面测试，桌面使用已有插件产物和模拟模型。"
id: agent-superagent-delivery-review
role: requirement
state: confirmed
rules:
  - agent-superagent-dependencies
inputs:
  - src/main/janus/superagent/delivery-review.ts
  - src/main/janus/superagent/store.ts
  - src/main/janus/superagent/persistence.ts
  - src/main/janus/superagent/worker-dispatch-intent.ts
  - src/main/janus/superagent/work-group-results.ts
  - scripts/engine-directory-reads.mjs
  - src/main/llm/chat-orchestrator.ts
  - src/renderer/src/components/janus/workerBoard.ts
  - src/renderer/src/components/janus/WorkerTile.tsx
  - src/renderer/src/components/janus/WorkerRecovery.tsx
  - src/renderer/src/components/janus/SuperAgentWork.tsx
  - src/renderer/src/components/janus/useJanusChat.ts
  - vendor/janus-agent/manifest.json
  - tests/unit/superagent-delivery-review.test.ts
  - tests/unit/superagent-routing.test.ts
  - tests/unit/superagent-store.test.ts
  - tests/unit/superagent-desktop-dispatch.test.ts
  - tests/unit/superagent-workers.test.ts
  - tests/unit/superagent-worker-mcp.test.ts
  - tests/unit/superagent-board.test.ts
  - tests/unit/superagent-continuity.test.ts
  - tests/unit/conversation-topics-ui.test.ts
  - src/renderer/src/components/janus/deliveryStatus.ts
  - vendor/janus-agent/superagent-delivery-review.patch
  - tests/e2e/desktop-superagent.spec.ts
checks:
  report:
    proof:
      basis: f471d3dfc5dd40e5003b2e5b7a4577d98ab8066792aacf41b4ad6eb30289fe33
      method: "superagent-routing 省略验收条件派工，worker-mcp、workers 和 store 校验格式、执行与版本及 Windows 索引重试。superagent-delivery-review 核对无 pending、无模型复核和返工。隔离 Electron 使用本地 Codex 和模拟模型提交带失败及未运行项的 ready，正常收尾且复核请求计数为零。"
      result: pass
    expect: 普通派工可省略验收条件。提交时核对格式、执行身份和派工版本，当前 ready 报告覆盖已投递输入并正常结束后显示已完成。不创建待复核状态，不调用模型检查内容或自动返工。
  limits:
    proof:
      basis: b5b8212cc55c03cfa818511fafecaf1bc449f8ac3bf627b317ffdeeaee4cdb17
      method: "真实 stdio MCP 接受空检查数组。conversation-topics-ui 核对带检查失败的 ready 与 failure 分别显示已完成、执行失败，保留独立复核恢复入口。superagent-continuity 验证附带失败检查的交付仍能交接、限制传给下游，明确失败会阻止交接。superagent-routing 验证提问和答复。"
      result: pass
    expect: 检查项可为空。失败或未运行的检查和限制在报告中保留，不自动改变 Worker 自报状态，也不单独阻止跨项目交接。failure 显示执行失败，question 等待答复。
  unavailable:
    proof:
      basis: 31054ca46873de2b52efb7f4c33737c0e700fc6e611854175309a809f914eda6
      method: "superagent-delivery-review 模拟明确复核时的模型错误和超时，核对原报告保留且无返工。superagent-board、superagent-advice 验证当前与旧版复核不可用均不产生待办或遗漏建议。"
      result: pass
    expect: 模型不可用、超时、无有效结论时保留已交付和原报告，复核异常留在详情。不计入等你处理，不触发 Worker 重跑，不虚报独立验证通过。旧记录中复核器未返回结论的情况按同一规则展示。
  deep:
    proof:
      basis: f9c4cb29be4514a4454cfd1fc800f08aad0c7bdf18a536d114d212cfaae919a6
      method: "superagent-delivery-review 验证独立核实、强制测试条件、否定语句、补充输入和迟到结果。superagent-desktop-dispatch 覆盖单独指定验收 Worker。隔离 Electron 使用本机 Codex 和模拟模型验证两名并行 Worker 都结束后才启动验收。"
      result: pass
    expect: 用户明确要求独立复核或强制验收时才按本轮要求核实证据。编排指定的验收步骤仍按依赖执行。普通续接不沿用上一轮验收，旧报告或迟到的复核不能覆盖新要求。
---
# Worker 报告与按需验收

2026-12-28 确认取消普通任务的自动内容审核，取代 12 月 22 日的轻量复核方案。Worker 自主检查并判断任务能否交付。额外检查失败和未实测范围如实写入报告，系统不逐项推断任务成败。已完成表示交付已结束，不代表独立验收通过。

普通派工保留目标、约束和原文引用。只有当前用户原文明确要求时，才使用本轮验收条件。编排和工作组按约定步骤验收，上游报告和背景材料不能触发额外审核。继续核对实际执行结束、投递状态、交接版本和约定产物。历史报告保留原始类型，既有复核结果可回看。

Windows 上隔离桌面两次在原子替换 records.json 时遇到 EPERM。只在当前串行写入内对目标索引的 EPERM 或 EBUSY 重试最多三次，持续失败仍报错，不重新派工。
