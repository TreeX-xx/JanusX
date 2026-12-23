---
id: agent-superagent-worker-dispatch
role: decision
state: confirmed
inputs:
  - src/main/janus/superagent/scheduler.ts
  - src/main/janus/superagent/removal.ts
  - tests/unit/superagent-workers.test.ts
  - src/main/janus/superagent/desktop-service.ts
  - src/main/janus/superagent/desktop-chat-turn.ts
  - src/main/janus/superagent/worker-dispatch-intent.ts
  - tests/unit/worker-shortcut-routing.test.ts
  - src/shared/superagent-worker-settings.ts
  - tests/unit/superagent-desktop-dispatch.test.ts
  - src/main/ipc/superagent-handlers.ts
  - src/main/janus/superagent/project-workflow-tools.ts
  - src/main/janus/superagent/store.ts
  - src/main/janus/superagent/worker-model-catalog.ts
  - src/main/janus/superagent/worker-settings-tools.ts
  - src/main/janus/superagent/worker-settings.ts
  - src/main/janus/superagent/worker-task-settings.ts
  - src/main/janus/superagent/workflow-engine-labels.ts
  - src/main/janus/superagent/workspace-directory.ts
  - src/main/llm/chat-orchestrator.ts
  - src/main/llm/on-demand-tools.ts
  - src/main/terminal/claude-models.ts
  - tests/e2e/desktop-superagent.spec.ts
  - tests/unit/claude-conversation.test.ts
  - tests/unit/claude-worker-native.test.ts
  - tests/unit/llm/chat-turn-guard.test.ts
  - tests/unit/superagent-settings-tools.test.ts
---
# 受管 Worker 的投递和审批

受管 Codex 与 Claude Code 使用各自的模型和推理设置。派发固定工作目录、引擎与执行身份，原生审批和问题返回给用户。MCP 报告只作为本轮输入之一，中途断连需查实际执行状态。

同一目标默认交给一个 Worker。协调者按用户想完成的事情判断，适配多端、改动多个文件、测试和交付可以合成一项工作。提到同时测试、先开发再验收或并发问题时，不自动拆成多个 Worker。相关补充、修正与复验优先查看并继续原工作，排队也不另开替代工作。

用户明确要求拆分、并行分工、指定多名执行者或调用常驻流程时，保留实际分工和依赖。普通输入在工具选择和临时编排提交时都检查分工请求。用户明确要求新开一个 Worker 处理同一问题时，先查前一工作的目标、约束和原始输入，再单独新建工作。不得继续或重开旧卡。只问“在哪”时用工作列表或详情回答，不改变任务状态。其余情况下，已有未关闭的工作时，额外创建独立工作需要协调者从当前输入标出完全无关的新目标原文。同一创建请求重投沿用原工作。目标是否相关由协调者结合工作记录判断，宿主负责校验输入归属与原文。

一次计划读取一次策略，每种实际选中的后端只预检一次，启动每个执行时仍校验当前设置与可用性。

## 在主对话中调整 Worker 设置

SuperAgent 可以查询所有工作区共用的并发上限、各引擎的默认配置和原生模型支持的推理强度。修改必须关联本轮用户原文。未选项目时可改并发上限和引擎默认值，指定 Worker 需要绑定项目。并发上限不能低于当前已占用的名额。修改默认值只影响后续按默认配置启动的 Worker，主对话模型保持独立。

本次派工可单独设置一项任务、整份计划或其中一个步骤。宿主先校验整份计划，再按工作 ID 保存选择并入队。已保存的流程模板保持原样。重复派工保留原选择，任务卡回执说明是否匹配本次要求。

排队和等待依赖的工作按工作版本修改。已经启动的 Worker 按项目、工作和执行实例核对身份。当前轮及其中的补充输入继续使用原配置。下一轮投递前校验原生模型和强度，收到原生回读后才能认定新设置已生效。
