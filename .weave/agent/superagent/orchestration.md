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
      basis: f1fae27f8c74f3e3b02ca1bd9eff6f3db7ad7867d3a19a496ba187e5854efc30
      method: "worker-shortcut-routing 验证从一次编排保存模板并换对话调用。隔离桌面使用模拟模型验证重启后按命名流程新版本执行，上次选择和答复不重放。"
      result: pass
    expect: 用户可预先定义并保存命名流程，也可从已有编排保存。切换对话、重启后仍能在同一项目用新目标直接调用，无需复述步骤。保存不启动任务，复用不重放上次输入和审批。
  manage:
    proof:
      basis: 7cca6c76e4375687da7a5c1f683b9b00baf73f7a5b46fafb494b2efa545b48af
      method: "conversation-topics-ui 实测新建、另存、编辑、调用与删除，worker-shortcut-routing 核对失效选择、旧版本与同名项目隔离。桌面以模拟模型验证删除流程后原有运行仍继续。"
      result: pass
    expect: 可以在当前项目新增、查看、修改、调用和删除常驻流程。用户能区分只改本次与修改长期规则。删除后流程从可用集合移除，不能经旧选择或名称继续创建新运行，已有运行和记录保持原归属。
  knowledge:
    proof:
      basis: 9481b836e9fecdc241c695ca55c996fd0c6a0e41937458eec06fe2452c2e5790
      method: "weave-plugin 和 superagent-workflows 回归授权接入、不同项目隔离、撤权与必要依据校验，确认本次验收及返修复用固定版本，新运行重读。"
      result: pass
    expect: SuperAgent 与受管 Worker 可按授权接入 Weave。常驻流程可引用项目需求与验收条件，后续调用能获取当前项目对应的规则，追溯本次使用的依据。无关项目不共享知识，无法读取的必要依据会明确提示。
  language:
    proof:
      basis: 56e2e9d52f84eb6bc5060881046fc432cb0dfef8e967a45a867c79fa1cdf823c
      method: "superagent-desktop-dispatch、worker-shortcut-routing 与 janus-agent-ports 回归命名调用、中文改版、查询及歧义澄清。四卡实测显式补充不发起协调者新轮次。"
      result: pass
    expect: 自然语言能区分查看、制定、调用、修改和删除常驻流程。中文说出流程名称与新目标或已在界面选中流程时，协调者能找到对应工具并遵循所选流程。仅询问规则不派工，名称或项目有歧义时先澄清。
  workspace:
    proof:
      basis: 876dc8eeb2f28db10c90ac3277d455828d6f6184ef15e973d89146c1117f6f71
      method: "superagent-board 核对原始分组、暂停与排队顺序。conversation-topics-ui 在 320 至 1190 像素宽度验证六组总览、共享名额、提案缩图、真实进度、返修、筛选返回和批准定位。桌面模拟模型验证命名流程版本、运行目标、删除与复验。"
      result: pass
    expect: 新编排界面可以查看分工、依赖和执行状态，能从临时编排保存常驻流程、管理已保存的规则并再次调用。用户能分清正在使用的版本、本次目标和长期规则。
---
# 常驻流程的制定与调用

用户可以先说「把 Claude 开发、Codex 独立验收、失败最多返修一次存为『开发验收』」，以后只需说「按开发验收做登录页」。新界面要让用户在查看编排时直接找到保存、查看和复用入口。

常驻流程可关联 Weave 中的需求、决策和验收条件。项目知识接入遵循[Worker 协作和项目授权](work-items.md)。[回答接续与要求交接](handoff.md)适用于每次运行。预设的[人工决策](decision-points.md)在编排依赖线上处理。

用户已确认[第二版交互稿](orchestration-plan.md)的常驻流程列表与预览、并行编排总览和单条编排画布。流程管理、总览、单条画布和消息输入共用当前工作区。

## 实施约定

- 常驻流程在当前项目内按身份和版本保存。可以直接新建，或将一次运行的分工另存，保留依赖、引擎、决策规则、返修上限和 Weave 引用。每次调用使用新目标。另存表单不自动复制上次目标、回答、审批、报告、已作出的选择或知识快照。
- 保存与删除只改变可调用的规则。改版和删除校验项目、原始提交及预期版本。旧版本按身份和版本仍可回看，同名重建产生新身份。每次启动固定采用的版本，本次补充和覆盖不改写原规则。
- 自然语言输入按可见项目中的名称匹配，区别查看、保存、长期修改、调用和删除。工具按操作提供。多候选先澄清，缺目标只补问目标，项目启动仍走原入口。界面选择绑定项目、身份和版本。
- Weave 沿用插件项目授权与 Worker 设置。规则保存主题或验收项引用，启动时解析本次快照，后续验收和返修沿用同一依据，再次运行重新读取。缺失或撤权会阻止依赖派发。无引用的流程不依赖插件。
- 总览按当前对话中的实际运行分组，显示版本、进度、共享名额和排队状态。可定位待决定事项，重复目标用序号区分。选用流程后仅跟随本条消息创建的运行，主动切换取消跟随。未提交的编辑、选择和回答仅在当前工作区内暂存。
