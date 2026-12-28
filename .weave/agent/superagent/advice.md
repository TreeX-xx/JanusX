---
id: agent-superagent-advice
role: requirement
state: confirmed
progress:
  stage: done
  summary: "已完成默认关闭的主动思考首版，提问、明确异常和交付遗漏可显示建议与依据。草稿仅供手动填入，用户提交后才回复。五项验收通过，桌面测试采用本地模拟模型。"
inputs:
  - plugins/superagent/src/WorkerSettings.tsx
  - src/main/ipc/superagent-handlers.ts
  - src/main/janus/superagent/desktop-service.ts
  - src/main/janus/superagent/worker-settings.ts
  - src/main/janus/superagent/work-groups.ts
  - src/main/janus/superagent/worker-advice.ts
  - src/main/janus/superagent/advice-model.ts
  - src/main/llm/chat-orchestrator.ts
  - src/shared/superagent-worker-settings.ts
  - src/shared/worker-advice.ts
  - src/shared/ipc/superagent.ts
  - src/preload/index.ts
  - src/renderer/src/components/janus/useSuperAgentWorkFeed.ts
  - src/renderer/src/components/janus/WorkerAdvice.tsx
  - src/renderer/src/components/janus/WorkerAdvice.module.css
  - src/renderer/src/components/janus/WorkerTile.tsx
  - src/renderer/src/components/janus/WorkerQuestionCard.tsx
  - src/renderer/src/components/janus/SuperAgentWork.tsx
  - src/renderer/src/i18n/locales/zh-CN/janus.json
  - src/renderer/src/i18n/locales/en/janus.json
  - src/renderer/src/i18n/types.ts
  - tests/unit/superagent-advice.test.ts
  - tests/unit/superagent-work-ui.test.ts
  - tests/unit/superagent-ipc.test.ts
  - tests/unit/superagent-worker-settings.test.ts
  - tests/unit/llm/chat-turn-guard.test.ts
  - src/renderer/src/components/ConversationQuestions.tsx
  - tests/e2e/settings-controls.spec.ts
  - tests/e2e/island-harness/settings-plugins.tsx
  - tests/e2e/desktop-superagent.spec.ts
  - scripts/plugins/check-superagent-desktop.mjs
checks:
  question:
    proof:
      basis: 89eefa3f0108c030e66770e6f2944fdcfa7895392174ffc8533296fdae83ef65
      method: "superagent-work-ui 验证原生与报告提问在等候、输入、填入、编辑和忽略时保留草稿，只提交一次最终文本。desktop-superagent 用本机 Codex 和本地模拟模型确认未提交的建议不进入 Worker 或下游验收，用户明确分享的原文才会传递。"
      result: pass
    expect: 开启后，Worker 问题报告和非敏感原生提问出现时，SuperAgent 在后台准备有依据的建议。用户可直接回答，不必等待建议。建议不覆盖已有草稿，不代选、不代答、不自动同步给下游。
  failure:
    proof:
      basis: a5b63fda1552d4190fd9f4c2349146dd637c09a990036e5a4596a6156f2ba0ba
      method: "superagent-advice 覆盖失败报告、中断、启动前的阻塞和原生控制，确认排队、待审批、普通等待和停止不触发。desktop-superagent 在隔离项目模拟检查失败，验证建议无工具、无答复、无重试，原执行与记录数量不变。"
      result: pass
    expect: 明确的失败、中断或阻塞可触发原因分析和下一步建议。正常排队、待审批、等依赖和普通输出不触发。分析本身不能重试、重启、修改计划或批准操作。
  gap:
    proof:
      basis: e6488a02529d2f866118e154e2bd893d39542f42dbe81f456060d2c1621d1036
      method: "superagent-advice 核对当前复核、已通过、复核不可用及新输入过期。superagent-work-ui 核对复核更新后移除建议。desktop-superagent 用本机 Codex 和本地模拟模型复现漏交校验值，核对保留需补充状态，未新增输入或执行。"
      result: pass
    expect: 当前交付复核明确发现遗漏时，给出针对用户要求的补充建议。通过、复核器故障或过期报告不会被当作遗漏。建议不影响原验收结论和既有编排。
  scope:
    proof:
      basis: 530d586e047045c7792a8972c712fff0b2e40fad1c4a6d33f408705909f154f8
      method: "superagent-advice 覆盖重复事件、晚绑定模型、项目授权及路径、知识引用、提问换版、审批、敏感问题、用户补充、答复、关闭和迟到结果。superagent-ipc 验证窗口与项目授权，desktop-superagent 核对 Worker 提示中没有私有建议。"
      result: pass
    expect: 按项目、工作、执行和问题或报告版本隔离建议。同一事件不重复分析。回答、停止、撤权、版本变化或关闭功能后，不显示迟到建议。不把建议作为 Worker 指令或用户需求。
  settings:
    proof:
      basis: 1a31b57d15f0d79acd811e2497ac64b1a8ac280cd2f175b2a2ea46096c754945
      method: "settings-controls 用浏览器验证默认关闭、单独开启和关闭，与项目知识开关相互独立。superagent-worker-settings、superagent-ipc 与 superagent-advice 验证设置持久化、旧版写入兼容、关闭后清理和模型错误隔离。"
      result: pass
    expect: 插件设置可打开和关闭主动思考，说明额外模型调用及用户决策边界。功能关闭或模型不可用时保留原有工作和手动操作。
---
# SuperAgent 主动思考

用户确认首版覆盖 Worker 提问、明确异常和交付遗漏。担心模型误解用户意图，自动答复继续暂缓。分析只面向用户，权限审批和工作推进沿用原流程。详见[人工决策](decision-points.md)、[回答交接](handoff.md)和[交付复核](delivery-review.md)。持续监督和自主纠偏仍在[自主协作调研](autonomy.md)中讨论。

## 使用方式

在设置中打开 SuperAgent 插件的「主动思考」，保存后对新事件生效。默认关闭，和接入项目知识的开关相互独立。启用会额外使用派工对话的模型。建议在工作卡上显示，展开「查看依据」可核对模型引用的原文摘录。可直接操作，无需等待模型。

- 提问时可查看建议回复。只有适合填写自由文本且还没有输入或选择时，才显示「填入建议」。点按后仍可修改。只有提交才会回复，是否同步给验收沿用原来的选择。标为敏感的提问跳过分析。
- 明确失败、中断或有诊断的阻塞会显示原因与建议检查项。等待审批、等待依赖、普通输出和排队不触发分析。
- 当前报告的复核指出缺口、缺少验收证据或已达到返修上限时，建议用户下一步怎样补充。复核服务不可用时不推断存在遗漏。已有编排自身的推进条件和次数限制保持不变。

## 数据和执行边界

桌面宿主按项目、工作、执行、派工版本、最新输入和问题或报告标识检查是否仍需建议。只从当前工作的原始请求、派工目标、问题、诊断、报告和复核中取有限摘录。编排的合成指令不充当用户原话。有流程引用时仅使用已获授权的同项目知识快照。不采集原生会话日志、未发送草稿或其他工作的私有答复。建议调用没有工具权限，最多同时两次，每次模型调用限时 30 秒，不自动重试。

建议仅在本次运行的内存中保存。回答、停止、切换执行、撤权或关闭功能后，不展示失效结果。没有可用的派工模型时不补跑历史事件。生成失败或返回的引用无效时保留原来的手动入口，禁止把建议写入执行记录、验收标准或 Worker 的输入。

## 验证范围

单元和浏览器测试覆盖事件过滤、陈旧结果、问题版本、引用、授权、窄屏、草稿保护和手动提交。桌面验收在 macOS 使用本机 Codex 进程、隔离项目和本地模拟模型，分别检查提问、明确异常和交付遗漏的完整流程。未据此评估线上模型建议的准确率。
