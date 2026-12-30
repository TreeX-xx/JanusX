---
id: agent-superagent-parallel-processing
role: requirement
state: confirmed
progress:
  stage: done
  summary: "已在并行分析、指定汇总、后台任务和动态分工的基础上接入话题聚焦与对照、分支审批及自动回归主对话，当前验证使用本地模拟会话，未调用真实模型。"
rules:
  - agent-turn-lock
  - agent-superagent-dependencies
  - agent-superagent-environments
  - agent-superagent-recovery
inputs:
  - src/renderer/src/components/janus/JanusContextComposer.tsx
  - src/renderer/src/components/janus/SuperAgentApproval.module.css
  - src/renderer/src/components/janus/SuperAgentApproval.tsx
  - src/renderer/src/components/janus/SuperAgentBoard.tsx
  - src/renderer/src/components/janus/SuperAgentParallel.module.css
  - src/renderer/src/components/janus/SuperAgentParallel.tsx
  - src/renderer/src/components/janus/SuperAgentReply.tsx
  - src/renderer/src/components/janus/SuperAgentTopics.module.css
  - src/renderer/src/components/janus/SuperAgentWork.tsx
  - src/renderer/src/components/janus/SuperAgentWorkspace.module.css
  - src/renderer/src/components/janus/WorkerApprovalCard.tsx
  - src/renderer/src/components/janus/topicIndex.ts
  - src/main/janus/superagent/workspace-directory.ts
  - tests/unit/superagent-work-ui.test.ts
  - tests/unit/superagent-workspace-directory.test.ts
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
  - tests/e2e/desktop-superagent-live.spec.ts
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
      basis: babcf00856405585f09dcf22c16f112dd012f1d7d42d51b583b1a0043eb91d3a
      method: "macOS 上运行 conversation-topics、conversation-topic-routing 和 conversation-topics-ui。模拟三路输入及一项权限请求，核对定向停止、只读追问、切换与恢复、关联草稿不变，四路分屏逐一验证滚动位置和发送对象。确认合流后回答直接可见，重新打开不重发。"
      result: pass
    expect: 连续输入保持身份与顺序，明确目标可独立响应。关联追问不干扰原工作，定向停止不取消其他分析。
  join:
    proof:
      basis: 52dc48050dc8d906675914d958a9aaab475240592ff76b6c6149fe951dfbb44d
      method: "运行 conversation-topics 和 superagent-parallel，核对只等待指定的 A、B，排除 C 与重复来源，验证当前执行和交付版本，失败或停止返回真实终态。恢复队列或重投相同身份时未重复执行。"
      result: pass
    expect: 汇总只等待指定结果，失败和停止如实反馈。过期结果、重启和重投不重复执行。
  jobs:
    proof:
      basis: 8a55c2cac8384dd81a8b448e25fcfd8ce124fe447881277080495f7eb74681fe
      method: "运行 superagent-parallel、superagent-ipc 及 conversation-topics-ui。临时仓库的后台扫描从排队进入终态，核对工作归属、并发上限、单项取消、恢复未知状态且不重放。模拟并行期间另一话题能接收补充并继续输出。"
      result: pass
    expect: 可取消的长任务后台执行，前台仍能回答。完成和取消回到原工作，区分受理、终态和未知结果。
  planning:
    proof:
      basis: 8f4c9e7178657d259a6ef0c5c1c0caa60f3b5631e97317aaae09d1950659e691
      method: "运行 superagent-parallel、superagent-shared-checkout、superagent-workflows 和 conversation-topics-ui。验证冲突路径、范围未知与独立步骤的调度、版本变化和重复审批。浏览器模拟分工提议，核对预选不提交、草稿保护、失败重试和按当前版本确认。"
      result: pass
    expect: 多目标按归属处理。复杂目标能建议分工，按用户选择和授权执行，避免冲突写入和错误版本验收。
  revision:
    proof:
      basis: cf9a51af066d2bfce604cd57b62cbbc26fb1787e71c54560b5846303bb5ed1cd
      method: "运行 superagent-workflows 和 worker-shortcut-routing，核对运行中增加前置任务时保留原派工和执行身份，后续验收等待新增步骤。验证循环依赖、已启动步骤的依赖变更及失效版本不会生效。"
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

## 并行阅读和审批

同一组分析有两三个话题时默认聚焦一条，标签显示各自状态。三条对照按行显示最新内容。四条在宽窗保留可调分屏，窄窗可切换标签。查看标签、对照和此前对话不会改写草稿的发送对象。独立 Worker 的画布仍按[并行工作视图](parallel-view.md)管理。

待审批和待答复从进行中的话题数中分开统计。按工作区和话题将请求放在对应分支，其他分支继续处理。数字键只在选项获得焦点时生效。修改分工和改用单人只填草稿，已有其他发送对象或未指定的草稿时先保留原内容。提交按请求身份或方案版本核对，收到对应运行事件或版本更新后移除待处理状态。失败仍可重试。

并行结束后，当前组的问题和答复直接回到主对话。查看此前对话或仍有待处理项时保留阅读位置。恢复显示不触发重发、自动授权或重启已暂停的任务。

## 调度和核对

输入在判断项目之前保存事件标识和原目标。普通输入按顺序处理，指定工作走独立队列。同一时刻默认最多四路普通分析，另留一路只读追问。Worker 按原全局容量排队。定向停止与停止本次对话全部分析都不会代替停止 Worker。

`work_parallel` 可以生成建议、等待指定 Worker 报告或后台扫描 Git 跟踪的文件名。扫描最多两路，展示前 100 个匹配路径。构建和测试继续使用受管 Worker。结果保留在原项目和话题的工作卡，`work_activity` 供后续查询。未确认结束的操作重启后标记待核对，不自动重放。汇总是报告快照，独立验收仍需明确安排。

分工建议最多八步。修改目录重叠或写入范围未知时按依赖排序，空范围表示只读职责。合并验收依赖相关开发，沿用原有的工作区检查点与交接校验。修改范围是调度依据和任务约束，不提供文件系统隔离。旧版直接编排未声明范围时保持原有行为。各工作目录的合并、提交和权限决定保留现有审批。

## 复核范围

在 macOS 上使用临时仓库、本地 Codex CLI 和模拟模型端点验证桌面流程。检查了提交到运行之间的竞态、旧建议重复确认、补充后旧报告误用、共享目录路径别名、窄窗按钮溢出以及重启时的重复执行。Windows 专属进程控制与沙箱测试留待对应平台执行。未使用外部付费模型评估自然语言分类准确率。

## 后台 Worker 的补充指令

主对话结束后，同一根对话、同一项目中仍在排队、启动、运行或等待处理的 Worker 所属话题继续参与归属判断。后台执行不占前台分析名额，也不阻塞分析分支的汇总。明确指向 Worker 或话题的消息仍按原目标送达。

存在多个候选且用户只说“记得提供预览图给我”等未指定对象的补充要求时，先显示归属选择。保存候选话题和原始消息身份，用户选定后再继续。2026-12-28 Windows 浏览器用例用分割线和模型切换两个话题验证了这一顺序，选择分割线后，模型切换话题没有收到追加消息。

## 已结束话题的追问

2026-12-28。同一根对话、同一项目中，最近一组并行分析已交付报告或已有两个分支给出回答时，后续提问仍能选择各分支。需要分类时还可带上其他最近交付的三个话题。候选保留目标、最近提问和报告摘要，按语义匹配改述，不要求关键词相同。单一空闲对话继续复用，用户明确指定的投递对象优先。

多项目时，项目判断可同时返回话题。宿主重查项目路径和候选归属，进入队列后再核对话题是否变化。候选缺失或失效时重新判断，歧义保留选择。只问已交付结果时独立只读回答，不能把追问当作变更指令。查看[原文和版本核对](long-context.md)。

本地快照回放中，后台设计任务执行时的候选由一个变成六个，包含原先漏掉的速度分析。浏览器模拟路由验证跨项目改述追问只调用一次分类。候选范围有限，模拟回答不能证明真实模型的归类准确率。
