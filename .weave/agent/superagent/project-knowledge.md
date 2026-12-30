---
id: agent-superagent-project-knowledge
role: requirement
state: confirmed
rules:
  - plugins-weave
  - blueprint-shared-knowledge
progress:
  stage: done
  summary: "已实现单一开关、独立使用、脉络检索、蓝图 Plus 项目简报和推演。主对话可直接新建和维护方案。方案、进度与实测记录逐次确认后回写。已验证插件降级、隔离、撤权和过期保护，模型调用使用本地替身。"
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
      basis: 872922973549e161dd45cdfa5a8b83659e64ee98e5fe8a37e7e7b9c38308dd9a
      method: "运行 superagent-project-knowledge、chat-turn-guard、weave-plugin，临时项目用随附 MCP 读取规则与需求，核对蓝图 Plus 简报、授权范围、撤权与工作树切换、简报缺席时的降级。主对话以本地模型替身验证可见工具。"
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
      basis: e82f4b1d8f439f826c93a66f32c7575fa4e22fa0e172b276a5ba7d2f76bc579f
      method: "运行 superagent-project-knowledge 与 chat-turn-guard，实测临时项目进度回写、实际通过与失败的验收证据、简报同步及一次性写入审批。核对拒绝、撤权、只读、未执行、旧版本、报告或输入变化不提交，以及其他窗口无法代答。"
      result: pass
    inputs:
      - src/main/janus/superagent/project-knowledge-tools.ts
      - src/main/llm/chat-orchestrator.ts
      - tests/unit/superagent-project-knowledge.test.ts
    expect: 进度和验收证据按授权分别更新同一份脉络记录，蓝图 Plus 读取同一来源。联动开关本身不授予写权限。只读、取消或来源失效时不能提交，不把草稿或未实测内容当成验证通过。
  document:
    proof:
      basis: e001d6ce9ecc9e8d16727f498b8c9963fed5786bc4ad52503152548570b9c779
      method: "临时项目接入随附 Weave MCP，实测新建想法、草稿、需求，采纳为决策，跨页读取、局部替换及回读。验证重复标题、拒绝、过期版本、撤权和只读拦截。chat-turn-guard 用模型替身核对工具范围与确认来源。Chromium 覆盖主对话自动展开、深浅色、窄窗、预览、确认、拒绝、提交失败重试及回执打开文件。chat-timeline 覆盖回执恢复。"
      result: pass
    inputs:
      - src/main/janus/superagent/project-knowledge-tools.ts
      - src/main/janus/superagent/weave-document.ts
      - src/main/llm/chat-orchestrator.ts
      - src/shared/ipc/llm.ts
      - src/shared/chat-timeline.ts
      - src/shared/ipc/janus-chat.ts
      - src/shared/weave-document.ts
      - src/renderer/src/components/janus/janusRuntimeState.ts
      - src/renderer/src/components/janus/SuperAgentApproval.tsx
      - src/renderer/src/components/janus/SuperAgentApproval.module.css
      - src/renderer/src/components/janus/JanusChat.tsx
      - src/renderer/src/components/janus/SuperAgentTopics.tsx
      - src/renderer/src/components/janus/useJanusChat.ts
      - tests/unit/llm/chat-turn-guard.test.ts
      - tests/unit/superagent-project-knowledge.test.ts
      - tests/unit/conversation-topics-ui.test.ts
      - src/renderer/src/i18n/locales/zh-CN/janus.json
      - src/renderer/src/i18n/locales/en/janus.json
      - src/renderer/src/components/janus/SuperAgentWorkspace.tsx
      - src/renderer/src/components/janus/SuperAgentReply.tsx
      - tests/unit/chat-timeline.test.ts
    expect: 在获授权的主对话中明确要求记录时，可直接新建或维护方案。单独保存不派工，普通讨论、推演和只读场景不写入。一次性审批展示变更与完整文档，拒绝、撤权或版本冲突时不覆盖原文。只有回读一致才在所属回复保留文档入口。
  scenario:
    proof:
      basis: 74cd7eefd5f1aae74815fcefcb2ae6d30c2621556a72ba32951cdd304b31d0ce
      method: "运行 conversation-topics-ui 的蓝图 Plus 推演入口用例，验证项目偏好和双插件授权。chat-turn-guard 与 superagent-project-knowledge 验证推演仅开放预览，隔离派工和脉络文档更新。blueprint-scenarios 的 7 项本地推演测试通过。"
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

## 主对话记录方案

在 SuperAgent 里讨论方案时，用户可以直接说「把刚才的方案记录下来，先不实施」「把这点补充到原方案」或「就用这个方案，把它记为决策」。普通讨论和明确拒绝保存时保持只读。单独记录由主对话完成，只有另外要求实施时才安排开发。

先检索相关主题。暂缓的想法和方案草稿保留草稿状态，明确采纳后才记为决策或需求。新增使用已有模块，补充或局部替换沿用原主题的路径和标识，保留无关段落与验收依据。目标不明确时先向用户核对。

写入复用一次性审批卡片，显示项目、路径、标题、类型和本次内容，支持查看原文与写入后的完整文档。确认期间撤销授权、切换工作树或原文发生变化就停止提交。回读核对成功后，在所属回复下显示可打开文档的回执。主对话收起时沿用原有摘要，下一条回复替换摘要。
