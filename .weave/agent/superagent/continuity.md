---
id: agent-superagent-continuity
role: requirement
state: confirmed
progress:
  stage: done
  summary: "已交付跨项目历史检索、版本核对、续接与引擎交接、工作组确认和依赖校验，重启后由用户确认恢复，六项验收均已通过。"
rules:
  - agent-superagent-dependencies
  - agent-superagent-environments
  - agent-superagent-recovery
  - agent-superagent-worker-dispatch
inputs:
  - package-lock.json
  - package.json
  - plugins/blueprint/build-dependencies.lock.json
  - plugins/blueprint/package-lock.json
  - plugins/blueprint/package.json
  - src/main/ipc/superagent-handlers.ts
  - src/main/janus/superagent/continuity-tools.ts
  - src/main/janus/superagent/desktop-chat-turn.ts
  - src/main/janus/superagent/desktop-service.ts
  - src/main/janus/superagent/parallel-tools.ts
  - src/main/janus/superagent/store.ts
  - src/main/janus/superagent/work-group-plan.ts
  - src/main/janus/superagent/work-group-results.ts
  - src/main/janus/superagent/work-groups.ts
  - src/main/janus/superagent/work-history.ts
  - src/main/janus/superagent/work-versions.ts
  - src/main/janus/superagent/workspace-directory.ts
  - src/main/llm/chat-orchestrator.ts
  - src/main/llm/on-demand-tools.ts
  - src/preload/index.ts
  - src/renderer/src/components/janus/SuperAgentHistory.module.css
  - src/renderer/src/components/janus/SuperAgentHistory.tsx
  - src/renderer/src/components/janus/SuperAgentWorkspace.tsx
  - src/renderer/src/components/janus/ToolCallCard.tsx
  - src/renderer/src/components/janus/WorkContinuity.module.css
  - src/renderer/src/components/janus/WorkGroups.tsx
  - src/renderer/src/components/janus/WorkTimeline.tsx
  - src/renderer/src/i18n/locales/en/janus.json
  - src/renderer/src/i18n/locales/zh-CN/janus.json
  - src/shared/ipc/superagent.ts
  - src/shared/work-continuity.ts
  - tests/e2e/desktop-superagent.spec.ts
  - tests/helpers/test-suites.ts
  - tests/unit/conversation-topics-ui.test.ts
  - tests/unit/superagent-continuity.test.ts
  - tests/unit/superagent-delivery-review.test.ts
  - tests/unit/superagent-ipc.test.ts
  - tests/unit/superagent-scheduling.test.ts
  - tests/unit/superagent-workspace-directory.test.ts
  - vendor/janus-agent/manifest.json
  - vendor/janus-agent/superagent-continuity.patch
checks:
  recall:
    proof:
      basis: cd3ec328695cf08806ef296e62c1ab69665b14db85e2bd021cde3d75f9e5a0e9
      method: "superagent-continuity 在两个临时项目用相同标题、中文原话、相近词和工作状态检索并中途撤销一个项目的访问权，核对来源和只读行为。desktop-superagent 通过真实 IPC 在已有记录定位 Desktop feature，分别核对列表摘要、执行报告和预览前后模型及 Worker 请求数。"
      result: pass
    expect: 获准项目的工作可以从同一入口搜索、按项目等条件筛选并查看原文、报告、历史执行和关联。查询不启动 Worker。多个可能执行目标需区分，不依赖当前浏览位置。
  resume:
    proof:
      basis: 84f19b5432bae675bad132054e043e9212a5736db6d1d075fd28d2d8010fd45b
      method: "在 superagent-continuity 实测同一提交的本地文件变化、新提交和已回收工作树，核对旧报告、提交和用户后续编辑。继续与重开保留编号，交给 Claude 后新工作含原指令和检查，取消派发后仍防止原工作与接手者同时写入。桌面另测修复预览和放弃。"
      result: pass
    expect: 能核对历史与当前代码版本，区分继续、重开、扩展、修复和跨引擎交接。原记录保留，交接沿用必要材料，原执行未安全结束时不启动接手写入。
  projects:
    proof:
      basis: ba3cbe3e6fcd37da677a7aec62368480fb09ae837e43f8c6f127578d3673266f
      method: "desktop-superagent 在隔离配置用本机 Codex 和本地模拟模型，一条请求为两项目预览分工，确认后按各自目录派发。superagent-continuity 将全局名额降为一，核对排队顺序、单项目停止、父工作组关联和目标引擎身份。"
      result: pass
    expect: 一个请求可分别安排多个项目的工作。每项执行保留自己的目标、项目与环境，遵守全局容量、明确授权和原工作补充规则。可追踪长期目标下的相关工作。
  dependencies:
    proof:
      basis: 924c79886d5aa8b1d9cf8ec47fe55b6e401d206794fde4ded52ce37b21568e34
      method: "superagent-continuity 分别改变上游产物、排队目录、传递依赖和项目授权，核对被阻止的步骤及仍可完成的独立项目。桌面双项目实测前置交付后下游收到版本和文件摘要，旧结果复查不重跑。"
      result: pass
    expect: 只有符合当前要求的上游结果才可放行下游。交接可核对来源、版本和约定产物，错误、等待、过期和撤权不误作完成。无关工作可继续。
  recovery:
    proof:
      basis: f5d44c2dfe75e2d8f0292f52edeca310adee8a08589e75da3c7a6112e3d498f6
      method: "superagent-continuity 并发提交同一确认、取消已排队和待依赖步骤，模拟重启后的已执行与缺失回执。核对重启无启动、缺失回执不重派、明确恢复仅认匹配事件。桌面实测退出再打开保持历史和静止状态。"
      result: pass
    expect: 重复确认、取消、重启和中断不重复派发。待执行步骤可见，只有明确继续并通过核对才可推进。
  interface:
    proof:
      basis: 50b048de4d83744a54b0bb2fb2311994e7a5c10c1638923106b4644288d48e76
      method: "conversation-topics-ui 在深色和窄屏查看执行详情、切换交接忙碌状态、预览并分别确认两份计划，核对指令、草稿、项目焦点和版本，跳转到当前页外的旧工作。用中文示例核对上游校验值、下游全局排队位置和 390 像素宽的确认按钮。Electron 检查真实双项目确认卡及历史修复预览与放弃。"
      result: pass
    expect: 用户可在对话中预览并确认工作组，在已有记录里查看历史详情、续接、交接、工作组进度和未完成原因。浏览不会修改派工对象。
---
# 长期任务续接与多项目协作

用户确认先实现[多事项输入与 Worker 协作](work-items.md)中的历史工作续接和多项目协作，沿用[并行处理](parallel-processing.md)、[环境审批](environments.md)与[实例回收](recovery.md)的边界。跨项目共同目标可关联多次执行。外部订阅、自主代答和蓝图 Plus 深度联动另行讨论。

## 查找与续接
<!-- weave: architecture id=recall-flow -->

用户可在「已有记录」搜索原话、报告、功能名、分支、提交、文件名或工作编号，按项目、状态、时间和引擎缩小范围。项目和工作编号共同定位记录。搜索、读原文和查看报告不派工，左侧项目和正在阅读的工作不决定输入归属。重名时用项目、工作编号、引擎和报告摘要帮助区分，展开后可核对各次执行的版本。无法确定时先问清目标。

「继续原工作」和「重新打开」保留工作编号。修复、扩展及明确切换引擎会新建关联工作，保留原始记录。旧实例未安全收尾或投递未确认时不交接。核对旧提交、当前分支、目录、未提交改动及差异后，再由用户确认计划。原目录已回收时允许选择当前项目，后续编辑保留，工作树创建、合并、删除和原生审批沿用已有流程。

工作报告落盘后另存当时可验证的 Git 信息。交付时存在未提交改动，会尝试记录受版本管理及未被忽略的工作文件的内容摘要。直接续接会复查目录、仓库、分支、提交和本地内容。原工作目录缺失、内容变化或无法核对未提交改动时，先预览新计划。没有记录的历史报告不补造快照。版本对照按基准提交列出最多 100 个文件，不保存工作树副本。交接展示目标、有效约束、原始指令、最近四次相关补充、检查和限制。长指令保留首尾片段、原文标识与摘要校验值。跨项目引用只传标题、历史版本及报告摘要。问题答复、无关背景和旧执行权限不自动继承。

## 多项目协作
<!-- weave: architecture id=groups -->

例如「先在组件库更新登录控件，交付指定的构建包，再接入桌面项目，同时整理文档」。协调层通过 work_history 查找和按页读取材料，work_group 提交一至八项工作的预览。确认页列出每项的项目、引擎、执行目录、依赖和约定文件。用户确认后，独立工作进入同一个全局队列。同一目录的写入串行安排。单独停止一个项目保留其他项目独立工作的队列位置。

每项工作仍由原引擎调度、启动和收尾。收到报告、原生进程退出、名额释放和复核结论分别判断。直接依赖方可收到报告摘要、检查结果、版本和指定文件的相对路径、大小及 SHA-256。不会自动复制文件、写入其他项目或授予额外文件权限。派发前、排队获得实际目录后及接收下游结果时核对相关依赖链。失效或缺失的依据阻止下游完成，已保存的成果可在历史里重新核对。

工作组独立持久化，成员仍归属各自项目。用户可在后续工作中保留与前一组的关联。确认和取消按版本生效，执行前先保存派发意图。重启后等待明确继续，有可靠回执才恢复跟踪，派发不明时不自动重发。取消后续派发不撤销已产生的改动，运行中的 Worker 可单独停止。已接手的执行器仍在运行时，原工作继续保持交接保护。

工作组卡片分别标明前置依赖、队列位置、执行状态和阻塞原因。交付后重新核对会检查当前报告和约定文件，发现变化时将相关结果标为过期，旧交付记录仍可查阅。修订需求或更换工作目录时，从关联工作发起新计划。
