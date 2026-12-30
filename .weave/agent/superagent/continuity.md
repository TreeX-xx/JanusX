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
  - src/main/janus/superagent/parallel-activities.ts
  - src/main/janus/superagent/parallel-tools.ts
  - src/main/janus/superagent/store.ts
  - src/main/janus/superagent/work-group-plan.ts
  - src/main/janus/superagent/work-group-results.ts
  - src/main/janus/superagent/work-groups.ts
  - src/main/janus/superagent/work-history.ts
  - src/main/janus/superagent/work-versions.ts
  - src/main/janus/superagent/worker-replies.ts
  - src/main/janus/superagent/workspace-directory.ts
  - src/main/llm/chat-orchestrator.ts
  - src/main/llm/on-demand-tools.ts
  - src/preload/index.ts
  - src/renderer/src/components/janus/BoardState.module.css
  - src/renderer/src/components/janus/HistoryReply.tsx
  - src/renderer/src/components/janus/historyRecords.ts
  - src/renderer/src/components/janus/RecordPanel.tsx
  - src/renderer/src/components/janus/SuperAgentHistory.module.css
  - src/renderer/src/components/janus/SuperAgentHistory.tsx
  - src/renderer/src/components/janus/TaskManager.tsx
  - src/renderer/src/components/janus/TaskManager.module.css
  - src/renderer/src/components/janus/WorkerInbox.tsx
  - src/renderer/src/components/janus/SuperAgentWorkspace.module.css
  - src/renderer/src/components/janus/SuperAgentWorkspace.tsx
  - src/renderer/src/components/janus/ToolCallCard.tsx
  - src/renderer/src/components/janus/PlanCard.module.css
  - src/renderer/src/components/janus/WorkContinuity.module.css
  - src/renderer/src/components/janus/WorkGroups.tsx
  - src/renderer/src/components/janus/GroupNotices.tsx
  - src/renderer/src/components/janus/WorkTimeline.tsx
  - src/renderer/src/i18n/locales/en/janus.json
  - src/renderer/src/i18n/locales/zh-CN/janus.json
  - src/renderer/src/stores/superagent-ui.ts
  - src/shared/ipc/superagent.ts
  - src/shared/work-continuity.ts
  - tests/e2e/desktop-superagent.spec.ts
  - tests/helpers/test-suites.ts
  - tests/unit/conversation-topics-ui.test.ts
  - tests/unit/superagent-continuity.test.ts
  - tests/unit/superagent-delivery-review.test.ts
  - tests/unit/superagent-ipc.test.ts
  - tests/unit/superagent-parallel.test.ts
  - tests/unit/superagent-scheduling.test.ts
  - tests/unit/superagent-workspace-directory.test.ts
  - vendor/janus-agent/manifest.json
  - vendor/janus-agent/superagent-continuity.patch
checks:
  recall:
    proof:
      basis: e1e2a1ef2e2c038061a2eb91ae44096e7e5e31c4687607f38c5538769e892f73
      method: "superagent-continuity 核对同名跨项目工作、权限撤回、原始回复定位与历史执行。Chromium 在同一任务区切换本对话和全部项目，打开详情后连续搜索，按项目筛选已有记录并查看原文和交接预览，未触发额外派工。"
      result: pass
    expect: 获准项目的工作可以从同一入口搜索、按项目等条件筛选并查看原文、报告、历史执行和关联。查询不启动 Worker。多个可能执行目标需区分，不依赖当前浏览位置。
  resume:
    proof:
      basis: 5f311b8799c7735502e85db4385c47984c1d5fe7bf2448f77b98373f70678341
      method: "superagent-continuity 在临时 Git 项目复测原工作续接、关闭后显式重开、变更版本、原工作树移除和引擎交接。Chromium 回归保留原项目和草稿、历史操作复核与交接前确认。"
      result: pass
    expect: 能核对历史与当前代码版本，区分继续、重开、扩展、修复和跨引擎交接。原记录保留，交接沿用必要材料，原执行未安全结束时不启动接手写入。
  projects:
    proof:
      basis: da9784ae69949c1559635474d2b8b0f3aba88e073b8227df27e7f66d9bf93921
      method: "superagent-continuity 用两个临时项目复测全局容量为一时的队列、独立分支、停止单个项目和跨引擎交接。Chromium 核对多项申请先选择，重新核对权限、切换只读不会自动派发。"
      result: pass
    expect: 一个请求可分别安排多个项目的工作。每项执行保留自己的目标、项目与环境，遵守全局容量、明确授权和原工作补充规则。可追踪长期目标下的相关工作。
  dependencies:
    proof:
      basis: 89bcccda061206e7053edb96fc4039bf22572f4c0e8db0e8e58111182c6b3876
      method: "superagent-continuity 与 superagent-parallel 使用临时项目复测放行条件。仍占用名额时等待，主动关闭后取消未启动的依赖项。独立分支继续运行并单独保留真实失败，过期产物、撤权与跨级证据变化仍会阻止交接。"
      result: pass
    expect: 只有符合当前要求的上游结果才可放行下游。交接可核对来源、版本和约定产物，错误、等待、过期和撤权不误作完成。无关工作可继续。
  recovery:
    proof:
      basis: 708cc75f31f812f1eea5a741e46b7e023ac6e9149dfd0e657dce08beb08f87ae
      method: "superagent-continuity 复测显式取消、重启、恢复和按修订重试。主动关闭保留工作编号和历史，旧版关闭诊断在只读还原后不再标为失败，原文件逐字节不变。已确认失败的步骤仅重试一次，已交付分支不重跑。"
      result: pass
    expect: 重复确认、取消、重启和中断不重复派发。待执行步骤可见，只有明确继续并通过核对才可推进。
  interface:
    proof:
      basis: 42b8416e358c7c08c34159822f6247d7203504e705042a43adb290b5da4d19c8
      method: "Chromium 在 320 × 420 分屏与宽窗从工具栏和已有记录打开任务，检查无框布局、图标提示、连续搜索、详情返回、多行草稿和发送。切换流程时保留草稿，前一条回复结束不取消新发送。复测工作组确认、失败与关闭状态、按轮次查看历史和交接前确认，浏览不会派工。"
      result: pass
    expect: 用户可在对话中预览并确认工作组，在已有记录里查看历史详情、续接、交接、工作组进度和未完成原因。浏览不会修改派工对象。
---
# 长期任务续接与多项目协作

用户确认先实现[多事项输入与 Worker 协作](work-items.md)中的历史工作续接和多项目协作，沿用[并行处理](parallel-processing.md)、[环境审批](environments.md)与[实例回收](recovery.md)的边界。跨项目共同目标可关联多次执行。外部订阅、自主代答和蓝图 Plus 深度联动另行讨论。

## 查找与续接
<!-- weave: architecture id=recall-flow -->

工作区右上角的「已有记录」只显示历史图标，悬停或键盘聚焦时显示名称。打开后保留画布和输入草稿。它和「本对话已收起」使用同一个浮层组件。菜单最大宽度 416 像素，窄窗左右各留 10 像素。标题 16 像素，工作名 15 像素，单行至少 42 像素高。「等你处理」排在最前，随后是本次对话和更早的工作。列表以标题为主，未读用圆点、完成用对勾表示。只在跨项目时补充项目名。点开后先读回复，再按需查看文件改动、执行过程和本轮指令。

从右上角或「已有记录」打开「任务管理」，任务列表与「常驻流程」共用输入框上方的工作区。加载提示和空状态居中，列表与详情不加外框。输入框沿用当前草稿和投递目标，输入时任务保持展开。从记录进入时可逐级返回原来的查询。未读任务用圆点标记，悬停或用键盘聚焦仪表图标可查看所有工作区的名额占用。

任务列表默认查看全部已启用项目，可切换到当前对话，按名称和状态筛选。待处理排在运行中和排队之前。已结束的工作默认收起，未读项保持可见。按项目和工作合并通知标记，详情中逐条标为已读，可直接答复和审批。停止、关闭和模型设置放在更多菜单里。宽分栏并排显示列表与详情，窄分栏逐级返回，弹窗按分栏边界定位。

「已有记录」搜索框旁的筛选按钮展开更多条件。展开全部记录后，宽窗并排显示列表与详情，窄窗逐级返回。续接草稿按对话、项目和工作分别保留。

归档仅在本机记录项目、工作编号和修订号，不关闭工作。列表在分页前筛选未读与归档，活动和待处理工作不被归档隐藏。可以取消归档，有新修订时工作自动重现。桌面搜索可匹配已保存的公开回复，返回命中报告编号以定位轮次，不在列表返回回复原文，也不扫描执行日志。

用户可在「已有记录」搜索原话、报告、功能名、分支、提交、文件名或工作编号，按项目、状态、时间和引擎缩小范围。项目和工作编号共同定位记录。搜索、读原文和查看报告不派工，左侧项目和正在阅读的工作不决定输入归属。同名记录用更新时间区分，悬停可核对工作编号与引擎，展开后可核对各次执行的版本。无法确定时先问清目标。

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

## 工作组提示

待审批和待回复使用输入区内的统一控件。多项待处理时先选一项，按 Esc 可稍后处理，当前工作区保留原草稿。新完成的工作组在主对话入口短暂显示，悬停、聚焦或页面不可见时暂停三秒计时。打开旧对话不重播。

用户主动关闭工作后，等执行名额释放再结束跟踪。「已有记录」保留已关闭的工作和原报告。依赖它且尚未启动的步骤随之取消，独立分支照常执行。若其余工作均已交付或取消，整组标为已关闭，不弹失败或完成提示。旧版把关闭保存为失败时，按项目、工作编号和原工作标题核对旧诊断，仅修正展示，保留原记录。

独立分支的真实失败仍需提示。提示在主对话入口上方显示任务名和原因，展开详情可滚动查看步骤。输入框保持可用，提示不抢输入焦点。按 Esc 或点关闭按钮只收起提示，不取消工作。详情仍可从「已有记录」查看。

只有能确认单个新建或参考历史步骤失败、其余阻塞步骤均为尚未派发的下游时才提供重试。显式重试按工作组版本和失败工作版本核对身份、权限、空闲状态、项目与上游产物。保留已交付步骤，对派发结果不明的请求不重发。
