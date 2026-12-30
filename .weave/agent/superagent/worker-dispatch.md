---
id: agent-superagent-worker-dispatch
role: decision
state: confirmed
inputs:
  - src/renderer/src/components/janus/chatPersistence.ts
  - src/main/ipc/janus-chat-handlers.ts
  - src/main/janus/superagent/work-group-results.ts
  - src/main/janus/chat-store.ts
  - src/main/janus/superagent/worker-access.ts
  - src/shared/superagent.ts
  - src/renderer/src/components/janus/topicScheduler.ts
  - src/renderer/src/components/janus/useJanusChat.ts
  - src/renderer/src/components/janus/SuperAgentTopics.tsx
  - src/renderer/src/components/janus/useSuperAgentWorkFeed.ts
  - src/renderer/src/components/janus/workDetailSnapshot.ts
  - src/renderer/src/components/janus/workerBoard.ts
  - src/renderer/src/components/janus/WorkerTile.tsx
  - tests/unit/janus-chat-store.test.ts
  - tests/unit/conversation-topics.test.ts
  - tests/unit/conversation-topics-ui.test.ts
  - tests/unit/superagent-board.test.ts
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

## 只读分析接续实施

例如先分析模型切换提示突兀，追问调整计划，再确认复用普通会话设计。独立追问结束后，空闲时回到同一项目的原普通话题，按时间读回问答。有其他活跃目标时保留原话题作为候选。派工查重覆盖同一项目、同一根对话内的未关闭工作，包含失败和空闲记录。「那就去调整一致」这样的确认不能单独证明存在新目标。

用户明确要求实施时，协调者通过 work_read 读取原分析，再用 work_route continue 提交原编号、版本、accessMode 为 write、当前实施请求原文 implementationQuote 和确认后的目标与约束。宿主核对输入、工作状态和版本。已结束的单项分析可接续实施，尚有活动、待答问题或投递不明时保留原工作。失败报告对应的空闲实例退出后可释放并发名额。只读权限和旧审批不转移。新的执行保留原分析编号，带入报告摘要，同一内部话题可关联原始输入。重投同一请求返回已有实施编号，后续补充使用该编号。

画布用持久化关联保留一张任务卡，前期分析报告可展开，操作指向当前实施。独立目标和用户明确要求的新 Worker 各自展示。历史数据不按标题推断关联。

Windows 临时仓库和模拟执行器验证成功及失败报告的接续、单名额派工、重投和跨对话拒绝。模拟宿主浏览器回归覆盖模型切换追问、对话顺序、单卡回看失败分析和独立任务同屏。未验证在线模型的实际选路。

## 在主对话中调整 Worker 设置

SuperAgent 可以查询所有工作区共用的并发上限、各引擎的默认配置和原生模型支持的推理强度。修改必须关联本轮用户原文。未选项目时可改并发上限和引擎默认值，指定 Worker 需要绑定项目。并发上限不能低于当前已占用的名额。修改默认值只影响后续按默认配置启动的 Worker，主对话模型保持独立。

本次派工可单独设置一项任务、整份计划或其中一个步骤。宿主先校验整份计划，再按工作 ID 保存选择并入队。已保存的流程模板保持原样。重复派工保留原选择，任务卡回执说明是否匹配本次要求。

排队和等待依赖的工作按工作版本修改。已经启动的 Worker 按项目、工作和执行实例核对身份。当前轮及其中的补充输入继续使用原配置。下一轮投递前校验原生模型和强度，收到原生回读后才能认定新设置已生效。

## 投递前的保存与校验

2026-12-28。调度与自动保存共用同一份状态的写入回执，等待接收记录写入后才执行。未变的会话可以引用上次写入确认的版本，主进程拒绝过期引用，磁盘继续写入能独立恢复的完整快照。

创建工作时，若顶层遗漏目标，宿主可以复用同次调用明确提供的 context.goal。独立目标原文和从只读分析转入实施所需的授权仍须校验。交接时可同时读取报告和环境记录，每次至多核对两个输出文件。交付前继续检查执行、版本与报告是否变化。
