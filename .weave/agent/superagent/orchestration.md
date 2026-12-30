---
progress:
  stage: done
  summary: "已按确认稿交付常驻流程管理、按名称调用、Weave 依据、总览和多编排切换。隔离桌面重启后调用 v2，删除后原运行完成返修，五项验收通过。"
id: agent-superagent-orchestration
role: requirement
state: confirmed
rules:
  - agent-superagent-playbook
  - agent-superagent-entry
  - agent-superagent-dependencies
  - plugins-weave
inputs:
  - src/shared/project-workflow.ts
  - src/main/janus/superagent/project-workflow-library.ts
  - src/main/janus/superagent/project-workflow-tools.ts
  - src/main/janus/superagent/desktop-chat-turn.ts
  - src/main/plugins/session-mcp.ts
  - src/main/plugins/workflow-chat.ts
  - src/main/ipc/superagent-handlers.ts
  - src/shared/ipc/superagent.ts
  - src/main/llm/on-demand-tools.ts
  - src/main/llm/chat-orchestrator.ts
  - src/renderer/src/components/janus/ProjectWorkflowControls.tsx
  - src/renderer/src/components/janus/SuperAgentWorkspace.tsx
  - src/renderer/src/components/janus/SuperAgentBoard.tsx
  - src/renderer/src/components/janus/PlanCard.module.css
  - src/renderer/src/components/janus/SuperAgentWork.module.css
  - src/renderer/src/components/janus/SuperAgentWork.tsx
  - tests/unit/worker-shortcut-routing.test.ts
  - tests/unit/conversation-topics-ui.test.ts
  - tests/unit/weave-plugin.test.ts
  - tests/unit/llm/janus-agent-ports.test.ts
  - vendor/janus-agent/manifest.json
  - vendor/janus-agent/superagent-orchestration.patch
  - src/shared/superagent-workflow.ts
  - src/preload/index.ts
  - tests/unit/superagent-ipc.test.ts
  - tests/e2e/desktop-superagent.spec.ts
  - src/main/janus/superagent/desktop-service.ts
  - src/main/janus/superagent/project-workflow-intent.ts
  - src/main/janus/superagent/project-workflow-knowledge.ts
  - src/renderer/src/components/janus/WorkflowLibrary.tsx
  - src/renderer/src/components/janus/WorkflowLibrary.module.css
  - src/renderer/src/components/janus/WorkflowEditor.tsx
  - src/renderer/src/components/janus/WorkflowEditor.module.css
  - src/renderer/src/components/janus/WorkflowPreview.tsx
  - src/renderer/src/components/janus/DependencyArrow.tsx
  - src/renderer/src/components/janus/WorkflowPreview.module.css
  - src/renderer/src/components/janus/WorkflowOverview.tsx
  - src/renderer/src/components/janus/WorkflowOverview.module.css
  - src/renderer/src/components/janus/WorkflowDrafts.tsx
  - src/renderer/src/components/janus/workflowForm.ts
  - src/renderer/src/components/janus/workflowLayout.ts
  - src/renderer/src/components/janus/workerBoard.ts
  - src/renderer/src/components/janus/SuperAgentBoard.module.css
  - src/renderer/src/components/janus/JanusContextComposer.tsx
  - src/renderer/src/components/janus/topicScheduler.ts
  - tests/unit/superagent-workflows.test.ts
  - tests/unit/superagent-board.test.ts
  - tests/e2e/desktop-worker-inbox.spec.ts
checks:
  reuse:
    proof:
      basis: 1159e8963edfeaf8022c3cb7bfb81aff7e315364558c6540359a0452b3a16e3f
      method: "worker-shortcut-routing 从一次编排保存规则并换对话调用，核对保存时未派工及版本固定。桌面命名流程使用模拟模型和本机 Codex 验证重启后新运行按新版本执行且未沿用旧答复。"
      result: pass
    expect: 用户可预先定义并保存命名流程，也可从已有编排保存。切换对话、重启后仍能在同一项目用新目标直接调用，无需复述步骤。保存不启动任务，复用不重放上次输入和审批。
  manage:
    proof:
      basis: c308aba262605abbb4f33711c6cbb9c96ab915ceb25ea9bb34f776ea5f464996
      method: "浏览器实测常驻流程新建、另存、修改、调用与删除。worker-shortcut-routing 核对同名项目隔离、编辑冲突及失效选择，桌面核对删除后已在运行的流程仍能返修和验收。"
      result: pass
    expect: 可以在当前项目新增、查看、修改、调用和删除常驻流程。用户能区分只改本次与修改长期规则。删除后流程从可用集合移除，不能经旧选择或名称继续创建新运行，已有运行和记录保持原归属。
  knowledge:
    proof:
      basis: 4bb399520d9fd6c4c7f4c85053751b74b061a98ea26708cae659d4a4a0ff5498
      method: "运行 superagent-workflows、superagent-worker-settings、weave-plugin 和 superagent-project-knowledge，验证流程引用固定版本，授权工作树独立，撤权和缺少必要依据时阻止派工，普通任务可独立使用。"
      result: pass
    expect: SuperAgent 与受管 Worker 可按授权接入 Weave。常驻流程可引用项目需求与验收条件，后续调用能获取当前项目对应的规则，追溯本次使用的依据。无关项目不共享知识，无法读取的必要依据会明确提示。
  language:
    proof:
      basis: d34eddcb8cb0900eb917ceca8c86a9f9e7a067e365039eabe2a5e1034c405c87
      method: "superagent-desktop-dispatch、worker-shortcut-routing、janus-agent-ports 覆盖中文命名流程的查看、调用、修改、删除和歧义澄清，验证显式选择绑定本次请求，问规则不派工。"
      result: pass
    expect: 自然语言能区分查看、制定、调用、修改和删除常驻流程。中文说出流程名称与新目标或已在界面选中流程时，协调者能找到对应工具并遵循所选流程。仅询问规则不派工，名称或项目有歧义时先澄清。
  workspace:
    proof:
      basis: dc7bc644267d167c7a83bcfae17fc1e6c6b6cc3153ac7ae490b9768d8bfbd0c8
      method: "Chromium 切换常驻流程与任务管理，检查共用输入框、空流程入口和草稿。宽窄分屏查看并行步骤、依赖、状态和工作总览。复测已完成编排的原消息定位、另存流程、版本规则管理和再次调用。"
      result: pass
    expect: 新编排界面可以查看分工、依赖和执行状态，能从临时编排保存常驻流程、管理已保存的规则并再次调用。用户能分清正在使用的版本、本次目标和长期规则。
---
# 常驻流程的制定与调用

用户可以先说「把 Claude 开发、Codex 独立验收、失败最多返修一次存为『开发验收』」，以后只需说「按开发验收做登录页」。新界面要让用户在查看编排时直接找到保存、查看和复用入口。

常驻流程可关联 Weave 中的需求、决策和验收条件。项目知识接入遵循[Worker 协作和项目授权](work-items.md)。[回答接续与要求交接](handoff.md)适用于每次运行。预设的[人工决策](decision-points.md)在编排依赖线上处理。

用户已确认[第二版交互稿](orchestration-plan.md)的常驻流程列表与预览、并行编排总览和单条编排画布。流程管理、总览、单条画布和消息输入共用当前工作区。项目还没有常驻流程时，在工作区中央直接展示流程图标、说明和一个「新建流程」按钮。空白页和图标都不加卡片底板。

## 实施约定

- 常驻流程在当前项目内按身份和版本保存。可以直接新建，或将一次运行的分工另存，保留依赖、引擎、决策规则、返修上限和 Weave 引用。每次调用使用新目标。另存表单不自动复制上次目标、回答、审批、报告、已作出的选择或知识快照。
- 保存与删除只改变可调用的规则。改版和删除校验项目、原始提交及预期版本。旧版本按身份和版本仍可回看，同名重建产生新身份。每次启动固定采用的版本，本次补充和覆盖不改写原规则。
- 自然语言输入按可见项目中的名称匹配，区别查看、保存、长期修改、调用和删除。工具按操作提供。多候选先澄清，缺目标只补问目标，项目启动仍走原入口。界面选择绑定项目、身份和版本。
- Weave 沿用插件项目授权与 Worker 设置。规则保存主题或验收项引用，启动时解析本次快照，后续验收和返修沿用同一依据，再次运行重新读取。缺失或撤权会阻止依赖派发。无引用的流程不依赖插件。
- 总览按当前对话中的实际运行分组，显示版本、进度、共享名额和排队状态。可定位待决定事项，重复目标用序号区分。选用流程后仅跟随本条消息创建的运行，主动切换取消跟随。未提交的编辑、选择和回答仅在当前工作区内暂存。
- 对话中的编排记录卡汇总共同引擎和交付进度。已停止的步骤显示停止图标，保留已交付、阻塞和待决策等不同状态。有对应 Worker 的步骤可定位原工作，未派发且有独立目标的步骤可原地展开，不触发派发。一次性编排保留「存为项目流程」入口。
- 画布标题提供工作组切换。工作组和编排按实际依赖绘制空心起点、开放箭头与圆角折线，独立工作之间不连线。悬停或聚焦连线同时标出两端。点击、回车或向右和向下键定位下游，向左和向上键定位上游。收起卡片或调整窗口后重新测量连接位置。
