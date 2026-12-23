---
progress:
  stage: done
  summary: "决策已接到画布依赖线上，支持预选、稍后、明确提交和回看。未选只等待依赖分支，重启不代选，提案被替换后重新等待。桌面与窄屏回归通过。"
id: agent-superagent-decision-points
role: requirement
state: confirmed
rules:
  - agent-superagent-entry
  - agent-superagent-dependencies
  - agent-superagent-recovery
inputs:
  - src/shared/project-workflow.ts
  - src/main/janus/superagent/project-workflow-library.ts
  - src/main/janus/superagent/project-workflow-tools.ts
  - src/main/janus/superagent/desktop-service.ts
  - src/renderer/src/components/janus/SuperAgentBoard.tsx
  - src/renderer/src/components/janus/WorkerConnections.tsx
  - src/renderer/src/components/janus/workerBoard.ts
  - tests/unit/superagent-board.test.ts
  - tests/unit/superagent-workflows.test.ts
  - tests/unit/conversation-topics-ui.test.ts
  - vendor/janus-agent/manifest.json
  - vendor/janus-agent/superagent-orchestration.patch
  - src/shared/superagent-workflow.ts
  - src/preload/index.ts
  - src/main/ipc/superagent-handlers.ts
  - src/shared/ipc/superagent.ts
  - tests/unit/superagent-ipc.test.ts
  - tests/e2e/desktop-superagent.spec.ts
  - src/renderer/src/components/janus/WorkflowEditor.tsx
  - src/renderer/src/components/janus/WorkflowDecision.tsx
  - src/renderer/src/components/janus/WorkflowDecision.module.css
  - src/renderer/src/components/janus/WorkflowDrafts.tsx
  - src/renderer/src/components/janus/WorkerTile.tsx
  - src/renderer/src/components/janus/WorkerQuestionCard.tsx
  - src/renderer/src/components/janus/SuperAgentBoard.module.css
  - src/renderer/src/components/janus/WorkflowOverview.tsx
  - src/renderer/src/components/janus/workflowLayout.ts
  - src/renderer/src/components/janus/SuperAgentWork.tsx
  - tests/unit/worker-shortcut-routing.test.ts
  - tests/unit/superagent-work-ui.test.ts
  - src/renderer/src/components/janus/WorkerPreviewActions.tsx
checks:
  inline:
    proof:
      basis: 7414742dce49d21ab08f945999a743691e6513ebe23a4749c298517f4fa3075f
      method: "conversation-topics-ui 核对总览只显示来源匹配的两版提案，预选在原卡与总览一致，暂缓、确认、交接与回看在画布内完成。桌面模拟模型验证重启后仍能完成选择和答复。"
      result: pass
    expect: 人工决策显示在编排图中对应的依赖线上。用户能在原位置看到待决定事项、依据、受影响的后续步骤，完成选择并回看决定。处理决策无需跳转到独立页面或打开弹窗。
  wait:
    proof:
      basis: 49c0a223ab9f7ada7192e17f17ae7a2703b0a0d329ba88df5e12e08462684c0b
      method: "superagent-workflows 实测待决策时独立分支继续，只有依赖步骤等待，报告更新后重新确认。隔离桌面核对重启后仍需明确选择。"
      result: pass
    expect: 制定流程时可以约定等待本人决策。上游完成后，需要这项决定的步骤等用户明确回答再接收决定并继续。其他独立分支可以推进。每次调用单独作决定，旧决定不能代替新一轮的判断。
  route:
    proof:
      basis: 3ae5d3a987c537109b3dd468958fa095f79214d03df1d4c1075e92b32b13036f
      method: "总览实测分辨选方案、等你答复与等你批准，打开批准行只定位到原工作卡，不提交操作。四卡联动与 conversation-questions 核对授权范围、答复版本与补充互不替代。桌面实测选择后仍等待独立答复。"
      result: pass
    expect: 预设的流程决策、Worker 临时提问和原生审批可区分。提交选择不会代替权限批准，回答 Worker 也不会替用户放行流程决策。
---
# 编排中的等待决策

可以约定「先给我方案，等我选定后再开发」。人工决策嵌在产出方案和使用方案的步骤之间。用户已确认[第二版交互稿](orchestration-plan.md)。沿用工作卡的灰色依赖线，来线分别接入对应选项，确认时标明接收方，完成后原地收起。

## 选择与放行

- 在规则中声明问题、候选方案来源和等待决定的步骤。每个接收步骤直接依赖所有提案来源。来源报告通过检查后展示选项。决策节点不分配 Worker，不计入进度和名额。
- 方案卡与选项共用本轮交付报告中的预览引用。项目、工作目录、工作、对话和设计来源都匹配时显示已有缩略图，缺图则显示引擎标识。可以点方案卡或对应选项预选。稍后决定可以保留当前预选。只有用户明确确认才提交。记录项目、运行、决策、轮次、来源报告、期望修订和提交事件。同一提交可重试，不同窗口的过期选择要求刷新。
- 宿主派发前和实际启动前都检查放行条件。仅相关分支等待，独立工作照常调度。受影响的开发、验收与返修收到选项原文和报告身份。来源重做后需要新决定，与提案无关的返修保留原决定。
- 暂停和重启恢复都不构成确认。遇到无法识别的决策记录，保留原始数据，停止对应运行的派发并提示升级，其他运行可继续。

## 当前边界

Worker 临时提问直接移交用户回答，见[多事项输入与 Worker 协作](work-items.md)。暂缓由事件唤醒 SuperAgent 主动思考的方案。当前由用户判断和回答，待用户明确需要自动处理时再评估。
