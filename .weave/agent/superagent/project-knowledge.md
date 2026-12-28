---
id: agent-superagent-project-knowledge
role: requirement
state: confirmed
rules:
  - plugins-weave
  - blueprint-shared-knowledge
progress:
  stage: done
  summary: "已实现单一开关、独立使用、脉络检索、蓝图 Plus 项目简报和推演。进度与实测记录经确认后回写。已验证插件降级、隔离、撤权和过期保护，模型调用使用本地替身。"
checks:
  setting:
    proof:
      basis: 223eed78a9463411d34e2c4e4600cba435b31dce576492bce1e2f77f997e6302
      method: "Playwright 在深色、浅色和石板色下运行 settings-controls 的 7 项 SuperAgent 用例，检查单一开关、插件可用状态和管理入口。superagent-work-ui 与 superagent-worker-settings 验证保存、恢复和默认值。"
      result: pass
    inputs:
      - plugins/superagent/src/WeaveSettings.tsx
      - plugins/superagent/src/WorkerSettings.tsx
      - tests/e2e/settings-controls.spec.ts
      - tests/unit/superagent-work-ui.test.ts
    expect: 设置中只用一个「接入项目知识」开关。新用户默认关闭，已有选择保留。可管理脉络，不要求选择工作流或分别设置蓝图能力。
  worker:
    proof:
      basis: 739ed981b0d95f0fecc127ec4188632f6dde22ccece52d523c71fa71753d8edc
      method: "运行 superagent-worker-settings、superagent-workflows 和 weave-plugin，验证原偏好、跨项目授权、缺少可选插件时继续派工及必要依据缺失时阻止派工。Codex 和 Claude 原生程序以隔离配置和本地模型替身通过 6 项用例。"
      result: pass
    inputs:
      - src/main/janus/superagent/worker-settings.ts
      - src/main/janus/superagent/workflow-mcp.ts
      - src/main/janus/superagent/claude-worker.ts
      - tests/unit/superagent-worker-settings.test.ts
      - tests/unit/superagent-workflows.test.ts
    expect: 关闭时保持原有派工和用户配置。开启后新 Worker 在获准工作树只读使用脉络，无蓝图也可用。缺少可选插件时普通任务可独立运行，明确引用的必要依据仍须满足。
  knowledge:
    proof:
      basis: 35cdf3658501780d64910753863f3e1399e43c50db729e7bcbca337b331f866c
      method: "superagent-project-knowledge 用随附脉络 MCP 和蓝图 Plus 简报读取临时项目，核对规则、实现和验收缺口，覆盖简报不可用、切换工作树、撤权丢弃结果。chat-turn-guard 用模拟模型验证普通请求按授权获得简报。"
      result: pass
    inputs:
      - src/main/janus/superagent/project-knowledge-tools.ts
      - src/main/janus/superagent/project-workflow-knowledge.ts
      - src/main/llm/chat-orchestrator.ts
      - src/main/llm/on-demand-tools.ts
      - tests/unit/llm/chat-turn-guard.test.ts
      - tests/unit/superagent-project-knowledge.test.ts
    expect: 在获准的项目中，SuperAgent 可只用脉络检索规则、需求、决定和验收。蓝图 Plus 可用时自动获得同一份知识的项目简报，结合依赖、实现入口、进度和验收缺口安排工作。关闭、撤权或工作树变更后不交付越界结果。
  record:
    proof:
      basis: 3766bdcee2c7b7c5ec9f1cf82c3aeebbe5fac6537df04068a403062754e429de
      method: "superagent-project-knowledge 在临时项目预览并回读进度和成功、失败两种实测记录，核对蓝图 Plus 简报变化。验证取消、只读、未执行、撤权、确认期间报告或输入变化均未提交。chat-turn-guard 验证确认事件与写入。"
      result: pass
    inputs:
      - src/main/janus/superagent/project-knowledge-tools.ts
      - src/main/llm/chat-orchestrator.ts
      - tests/unit/superagent-project-knowledge.test.ts
    expect: 进度和验收证据按授权分别更新同一份脉络记录，蓝图 Plus 读取同一来源。联动开关本身不授予写权限。只读、取消或来源失效时不能提交，不把草稿或未实测内容当成验证通过。
  scenario:
    proof:
      basis: a8f2938075b6c178f8d42d71f8ad72f20158be9a12506bb01656d80ff7dceece
      method: "conversation-topics-ui 用浏览器验证授权、偏好、推演入口及问题保留。chat-turn-guard 校验 SuperAgent 只在推演轮次开放预览，隔离派工、知识更新和视图保存。blueprint-scenarios 通过本地样例验证推演协议。"
      result: pass
    inputs:
      - src/renderer/src/components/janus/JanusChat.tsx
      - src/renderer/src/components/janus/SuperAgentWorkspace.tsx
      - src/renderer/src/components/janus/useWorkerShortcuts.tsx
      - src/renderer/src/i18n/locales/zh-CN/janus.json
      - src/renderer/src/i18n/locales/en/janus.json
      - src/renderer/src/i18n/types.ts
      - tests/unit/conversation-topics-ui.test.ts
      - src/main/janus/superagent/project-knowledge-tools.ts
      - src/main/llm/chat-orchestrator.ts
      - tests/unit/llm/chat-turn-guard.test.ts
    expect: 在已接入项目知识且两项插件都获授权的项目中，SuperAgent 输入框提供「#推演」，可针对当前项目生成蓝图 Plus 推演预览。推演与派工分离，不能启动 Worker 或写入脉络。
---
# SuperAgent 接入项目知识

用户决定升级已有的 Worker 脉络开关。可以独立使用 SuperAgent，也可以用自己的工作流。开启后按当前任务需要使用可用能力，保留[常驻流程的必要依据](orchestration.md)和[独立验收的边界](delivery-review.md)。蓝图 Plus 与脉络共享知识，不建立另一套工程记录。

## 使用边界

「接入项目知识」沿用原来的脉络偏好。开启后，SuperAgent 在当前获授权的项目读取脉络，新启动的 Worker 只读访问其工作目录对应的资料。已有会话不重启，也不接管用户配置的工具。

蓝图 Plus 可用时，SuperAgent 可用项目简报核对依赖、影响范围和验收缺口。输入 `#推演` 和具体问题可以单独推演。普通任务无需选择工作流。

更新需求进度或验收结果时先预览，逐次确认后提交并回读。验收只采用同一工作树、当前派工最新报告中实际执行的检查。授权、依据或报告在确认期间变化时停止提交。进度完成不会自动标记验收通过。
