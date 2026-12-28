---
id: agent-superagent-parallel-processing
role: requirement
state: confirmed
progress:
  stage: done
  summary: "并行对话、指定汇总、后台任务、分工建议和运行中追加依赖已实现，五项验收通过。macOS 专项回归通过 471 项，另有 8 项 Windows 专测未运行。桌面四个流程与 Blueprint 六项兼容测试通过。"
rules:
  - agent-turn-lock
  - agent-superagent-dependencies
  - agent-superagent-environments
  - agent-superagent-recovery
inputs:
  - package-lock.json
  - package.json
  - plugins/blueprint/build-dependencies.lock.json
  - plugins/blueprint/package-lock.json
  - plugins/blueprint/package.json
  - src/main/ipc/superagent-handlers.ts
  - src/main/janus/superagent/desktop-chat-turn.ts
  - src/main/janus/superagent/desktop-service.ts
  - src/main/janus/superagent/parallel-activities.ts
  - src/main/janus/superagent/parallel-plan.ts
  - src/main/janus/superagent/parallel-tools.ts
  - src/main/janus/superagent/project-workflow-intent.ts
  - src/main/janus/superagent/worker-dispatch-intent.ts
  - src/main/janus/superagent/workflow-engine-labels.ts
  - src/main/llm/chat-orchestrator.ts
  - src/main/llm/on-demand-tools.ts
  - src/preload/index.ts
  - src/renderer/src/components/janus/JanusChat.tsx
  - src/renderer/src/components/janus/ParallelActivities.module.css
  - src/renderer/src/components/janus/ParallelActivities.tsx
  - src/renderer/src/components/janus/SuperAgentTopics.tsx
  - src/renderer/src/components/janus/SuperAgentWorkspace.tsx
  - src/renderer/src/components/janus/ToolCallCard.tsx
  - src/renderer/src/components/janus/topicScheduler.ts
  - src/renderer/src/components/janus/useJanusChat.ts
  - src/renderer/src/i18n/locales/en/janus.json
  - src/renderer/src/i18n/locales/zh-CN/janus.json
  - src/renderer/src/services/llm.ts
  - src/shared/conversation-topics.ts
  - src/shared/ipc/llm.ts
  - src/shared/ipc/superagent.ts
  - src/shared/parallel-work.ts
  - tests/e2e/desktop-superagent.spec.ts
  - vitest.config.ts
  - tests/helpers/test-suites.ts
  - tests/unit/conversation-topics-ui.test.ts
  - tests/unit/conversation-topics.test.ts
  - tests/unit/llm/chat-turn-guard.test.ts
  - tests/unit/superagent-ipc.test.ts
  - tests/unit/superagent-parallel.test.ts
  - tests/unit/superagent-shared-checkout.test.ts
  - tests/unit/superagent-workflows.test.ts
  - tests/unit/worker-shortcut-routing.test.ts
  - vendor/janus-agent/manifest.json
  - vendor/janus-agent/superagent-parallel.patch
checks:
  foreground:
    proof:
      basis: fa41219da54679e94afcf3f3f60f8600ae692905af00a1cccd67ea2a6b803dd0
      method: "Windows 运行 conversation-topics 和 conversation-topics-ui 定向回归，模拟宿主验证连续输入、定向停止、并行查询、分割线预览选取及等待首段输出的处理提示。按模型切换提示突兀、追问计划、复用现有设计、确认调整的顺序发送，确认查询独立只读，讨论和实施回到原话题，问答顺序正确且只出现一次。"
      result: pass
    expect: 连续输入保持身份与顺序，明确目标可独立响应。关联追问不干扰原工作，定向停止不取消其他分析。
  join:
    proof:
      basis: 2b5518db9a313e4f2e92fd8be7e376fbc8acfcfb807ec69a2daafde8ef4d87c9
      method: "conversation-topics 与 superagent-parallel 分别等待指定分支和指定工作，核对非目标仍运行、收尾前不放行、失败及停止传播、过期报告拒绝与恢复不重派。"
      result: pass
    expect: 汇总只等待指定结果，失败和停止如实反馈。过期结果、重启和重投不重复执行。
  jobs:
    proof:
      basis: a6391cb931d7b13adfedd1800f2f6f832038d420e9a71b7b3cac99d5e58b8edd
      method: "superagent-parallel 使用临时仓库验证模型轮结束后的后台扫描、并发上限、排队、单项取消与重启不重放。superagent-ipc 检查调用身份、作用域及返回事件，浏览器验证独立话题仍接受输入。"
      result: pass
    expect: 可取消的长任务后台执行，前台仍能回答。完成和取消回到原工作，区分受理、终态和未知结果。
  planning:
    proof:
      basis: b77217d489448e9ef4fa9c89c57d036c9bac41505cc9fb67d7605f5f1ba2ade8
      method: "superagent-parallel 与 superagent-shared-checkout 验证路径相交、写入范围不明、独立路径、引擎选择和重复批准。桌面用本机 Codex 和模拟模型确认拆分预览等待批准、两个独立任务执行、验收读取两份当前交付。"
      result: pass
    expect: 多目标按归属处理。复杂目标能建议分工，按用户选择和授权执行，避免冲突写入和错误版本验收。
  revision:
    proof:
      basis: 67ca4b947aa55353d60fe091fce6021dfda409f1107319023d94cb287b2adbf9
      method: "superagent-workflows 与 worker-shortcut-routing 核对增加后续检查时运行任务身份不变、验收等待新增步骤，拒绝改写已运行步骤、错误批准、过期版本和循环依赖。"
      result: pass
    expect: 运行中可按明确要求调整后续工作，保留修改前后依据、已执行记录和未受影响的工作，过期变更不生效。
---
# SuperAgent 并行处理与动态分工

用户确认连续派工、独立追问、复杂目标拆分、运行中新增工作四个场景，并要求开发和复核。沿用[已有派工规则](worker-dispatch.md)和[交接](handoff.md)。默认建议分工，用户选用后才执行。查看不改变送达对象，后台任务不代替审批。通用事件自主代答、跨设备托管仍按[自主协作调研](autonomy.md)另行讨论。

## 如何使用

- “把登录页交给一个 Worker，再单独排查退款接口。” 不同目标各自派工。后续补充沿用原工作，明确指定 Worker 时直达该工作。
- “现在为什么选这个做法？” 路由到独立追问时，Janus 取原话题的当前快照，只开放读取工具。更改目标、增加约束仍回原话题。
- “等 A 和 B 完成后再比较，不必等 C。” 分析分支只取选中的上下文。Worker 汇总独立等待指定报告，并记录报告、执行和分派版本。界面可取消汇总，原 Worker 继续运行。
- “先给我前后端分工建议，先不执行。” 查看建议中的引擎、目标、修改范围和依赖，可采用、调整、改填单 Worker 草稿或放弃。明确要求并行执行时沿用直接编排，用户选择的常驻流程仍优先。
- “在当前编排里增加文案检查，验收要等它结束。” 查看变更所指的运行和版本，确认后只新增步骤或给未启动步骤补前置条件。已启动的工作保留原身份，不替换已执行记录。

## 调度和核对

输入在判断项目之前保存事件标识和原目标。普通输入按顺序处理，指定工作走独立队列。同一时刻默认最多四路普通分析，另留一路只读追问。Worker 按原全局容量排队。定向停止与停止本次对话全部分析都不会代替停止 Worker。

`work_parallel` 可以生成建议、等待指定 Worker 报告或后台扫描 Git 跟踪的文件名。扫描最多两路，展示前 100 个匹配路径。构建和测试继续使用受管 Worker。结果保留在原项目和话题的工作卡，`work_activity` 供后续查询。未确认结束的操作重启后标记待核对，不自动重放。汇总是报告快照，独立验收仍需明确安排。

分工建议最多八步。修改目录重叠或写入范围未知时按依赖排序，空范围表示只读职责。合并验收依赖相关开发，沿用原有的工作区检查点与交接校验。修改范围是调度依据和任务约束，不提供文件系统隔离。旧版直接编排未声明范围时保持原有行为。各工作目录的合并、提交和权限决定保留现有审批。

## 复核范围

在 macOS 上使用临时仓库、本地 Codex CLI 和模拟模型端点验证桌面流程。检查了提交到运行之间的竞态、旧建议重复确认、补充后旧报告误用、共享目录路径别名、窄窗按钮溢出以及重启时的重复执行。Windows 专属进程控制与沙箱测试留待对应平台执行。未使用外部付费模型评估自然语言分类准确率。

## 后台 Worker 的补充指令

主对话结束后，同一根对话、同一项目中仍在排队、启动、运行或等待处理的 Worker 所属话题继续参与归属判断。后台执行不占前台分析名额，也不阻塞分析分支的汇总。明确指向 Worker 或话题的消息仍按原目标送达。

存在多个候选且用户只说“记得提供预览图给我”等未指定对象的补充要求时，先显示归属选择。保存候选话题和原始消息身份，用户选定后再继续。2026-12-28 Windows 浏览器用例用分割线和模型切换两个话题验证了这一顺序，选择分割线后，模型切换话题没有收到追加消息。
