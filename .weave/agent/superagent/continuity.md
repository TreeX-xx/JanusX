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
  - src/renderer/src/components/janus/PlanCard.module.css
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
      basis: 545e1e19b7d99dd75334ad6413020688c6584bed89cc22a709f7b65acafe028f
      method: "superagent-continuity 在两个临时项目按同名标题、中文原话、相近词和工作状态查找记录，检索过程中撤销其中一个项目的权限，确认没有启动 Worker。"
      result: pass
    expect: 获准项目的工作可以从同一入口搜索、按项目等条件筛选并查看原文、报告、历史执行和关联。查询不启动 Worker。多个可能执行目标需区分，不依赖当前浏览位置。
  resume:
    proof:
      basis: f5a748fdc1159cb5b78e0c9350722383ec5f64001a2362699ddc9c2777855908
      method: "superagent-continuity 在临时 Git 仓库验证同一提交下的本地修改、新提交、分支切换和原工作树回收。核对续接和重开保留编号、跨引擎交接、旧报告和后续编辑保留，验证旧计划明确改为只读才采用受限执行。"
      result: pass
    expect: 能核对历史与当前代码版本，区分继续、重开、扩展、修复和跨引擎交接。原记录保留，交接沿用必要材料，原执行未安全结束时不启动接手写入。
  projects:
    proof:
      basis: 7b580c55045714266a16346d01b9495b8245d3c320e95ca87a8eb118ca6ff626
      method: "superagent-continuity 在两个临时项目配合模拟执行器验证全局名额为一时的排队、跨项目独立派工、单项目停止、父工作组和引擎关联。核对重复修改后的重新核对与再次确认，刷新和只读切换均未派发。"
      result: pass
    expect: 一个请求可分别安排多个项目的工作。每项执行保留自己的目标、项目与环境，遵守全局容量、明确授权和原工作补充规则。可追踪长期目标下的相关工作。
  dependencies:
    proof:
      basis: d4b492d8543bdf2859ab01b0116c9b45778d2fbb5e3cedd141ceeab8a9b5c9fc
      method: "superagent-continuity 在临时项目中核对上游 ready 带额外失败检查可在收尾后交接且限制保留，failure 只阻止依赖项。更换引用文件、传递依赖变更与撤销项目授权均阻止放行。"
      result: pass
    expect: 只有符合当前要求的上游结果才可放行下游。交接可核对来源、版本和约定产物，错误、等待、过期和撤权不误作完成。无关工作可继续。
  recovery:
    proof:
      basis: 0f51f621e3b5f6a553474a7c9f9b1629561b117c43b7ec87a659255e5b4acbfb
      method: "superagent-continuity 用模拟执行器并发确认同一计划、取消排队及等待依赖步骤、模拟重启后已执行及缺失回执。确认重启未自动启动，缺失回执未重派，显式恢复只认匹配事件。另测旧版本确认及重复刷新被拒绝。"
      result: pass
    expect: 重复确认、取消、重启和中断不重复派发。待执行步骤可见，只有明确继续并通过核对才可推进。
  interface:
    proof:
      basis: bfc401e9a5a99644d3431717fa72ee1a6c45ae3d2a6a1f6250216c6acb797d9d
      method: "conversation-topics-ui 在 Chromium 以宽屏及 390 像素检查标题、项目、步骤及权限文字起点和编号居中，误差均小于 1 CSS 像素。另测键盘展开、版本变化与重新确认、只读切换、混合权限和项目、历史交接与两份计划分别确认。使用模拟 IPC，未运行桌面端到端。"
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

工作组确认卡按依赖编号展示步骤，共用项目、引擎和历史引用只显示一次。单链计划注明顺序，其他计划逐项标明依赖。展开环境可查看目录和提交，展开步骤可查看指令、历史材料和原工作。统一权限与确认操作同栏，混合权限逐项显示。全部只读时主按钮显示「开始分析」。同一滚动区出现多份计划时，操作栏随各自卡片滚动。待确认计划遇到本地文件、分支或提交变化时保存复核状态，不派发。重新核对保留工作目标和依赖，更新预览版本，需再次确认。文件列表以原提交为基准，包含计划前的本地改动，最多展示 100 项。仓库或目录身份变化时不能原地更换目标。

工作组步骤使用 accessMode 明确声明只读，复用单项派工的 Worker 权限限制。只有同一目录内所有步骤均为只读时才允许跟随同分支同提交的本地编辑，仍校验上游报告与文件。只读步骤不得要求文件产物。未启动且只含新建或参考历史、没有文件产物的计划可以整体改为只读，操作只更新预览。旧计划不按自然语言推断权限。

工作组卡片分别标明前置依赖、队列位置、执行状态和阻塞原因。交付后重新核对会检查当前报告和约定文件，发现变化时将相关结果标为过期，旧交付记录仍可查阅。修订需求或更换工作目录时，从关联工作发起新计划。
