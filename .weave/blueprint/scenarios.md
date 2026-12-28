---
progress:
  stage: done
  summary: "已实现 #推演、按工作树管理版本、分支回放、逐步核对依据和预览采纳。桌面与工具调用使用受控样例验证，尚未评估真实模型的判断质量。"
id: blueprint-scenarios
role: requirement
state: confirmed
inputs:
  - src/shared/conversation-capabilities.ts
  - src/renderer/src/components/AgentComposer.tsx
  - src/renderer/src/components/ConversationInput.tsx
  - src/renderer/src/components/janus/useWorkerShortcuts.tsx
  - src/renderer/src/components/AgentSessionPane.tsx
  - src/renderer/src/extensions/PluginWorkspaceHandoffHost.tsx
  - src/renderer/src/i18n/locales/en/terminal.json
  - src/renderer/src/i18n/locales/zh-CN/terminal.json
  - src/main/ipc/terminal-handlers.ts
  - src/main/llm/chat-orchestrator.ts
  - src/main/plugins/storage.ts
  - src/main/plugins/workflow-chat.ts
  - src/main/plugins/service.ts
  - plugins/blueprint/src/main/view-plan.ts
  - plugins/blueprint/src/shared/scenario.ts
  - plugins/blueprint/src/shared/personal-view.ts
  - plugins/blueprint/src/ui/weave/Editor.tsx
  - plugins/blueprint/src/ui/weave/model.ts
  - plugins/blueprint/src/ui/weave/scenario-store.ts
  - plugins/blueprint/src/ui/weave/scenarios.css
  - plugins/blueprint/src/ui/locales/en.json
  - tests/unit/blueprint-scenarios.test.ts
  - tests/unit/llm/chat-turn-guard.test.ts
  - tests/unit/plugin-workspace-handoff-ui.test.ts
  - tests/e2e/blueprint-local.spec.ts
  - tests/e2e/blueprint-plugin.spec.ts
  - tests/e2e/fixtures/blueprint-plugin-main.ts
  - plugins/blueprint/src/ui/plus.tsx
  - plugins/blueprint/src/ui/weave/Sidebar.tsx
  - plugins/blueprint/src/ui/weave/Scenarios.tsx
checks:
  trigger:
    proof:
      basis: 48e9409e4998f49710e45bd55bddff6e796ffedfe76d178d84be6b8565839eba
      method: "运行 conversation-topics-ui 的 SuperAgent 推演用例、chat-turn-guard、blueprint-scenarios 和 plugin-runtime。用模拟模型与本地样例验证显式触发、简报、协议、草稿和预览隔离，检查未触发时无推演预览，推演不开放派工或脉络写入。"
      result: pass
    expect: "用户用 #推演 主动发起请求。模型依据当前知识生成可回放草稿。未触发时不能暂存推演，生成和保存都不修改项目知识。"
  library:
    proof:
      basis: 2584c1771c293714b785a1676d7e9f6c2018eecd571eb325927ff456ec8160ad
      method: "运行签名 Electron 用例 blueprint-plugin.spec.ts，保存 V1、从 V1 追加 V2、对比、带回文件号和版本号、归档后恢复、导出两版 JSON、导入并重开。检查普通视图没有收到推演预览，重复提交旧版本被拒。单测从 V1 分出两个版本，核对父版本和原草稿保留。"
      result: pass
    expect: 从蓝图 Plus 已保存视图的推演分组重开草稿，可保存、查看历史版本、继续分支、归档、恢复、导入和导出。普通专属视图独立保留。
  evidence:
    proof:
      basis: c4f47e9b9e7064e46e175d509d1ed5ef56cbbbadbaa6312ac975dccb47bf6c30
      method: "签名桌面使用断网和撤权两步，核对实线约定、虚线假设、待确认项和真实验收状态。点依据展开 revoked，单独预览并确认生成决策，原文不变。修改 resume 后重开，相关步骤停用、总论隐藏，撤权步骤仍可看。单测另核对验收状态和整篇依据变化。"
      result: pass
    expect: 显示当前约定、提案假设、未决问题和验收状态。能回到依据，变化只暂停相关步骤。采纳需单独预览和确认写入。
---
# 蓝图 Plus 推演改动的影响

2026-12-19 讨论。优先用现有模型验证一个具体问题。用户从正在看的需求或资料出发，想知道改变一条规则后，哪些行为会改变、哪些保持不变、哪些还没有决定。

## 先试一次断网重连

从[手机远程连接](../remote/mobile/android.md)出发，问“允许断网后自动重连，已被撤权的设备怎么办？” 先对照同一版本的正常断网、撤销授权、关闭远程三个场景，再切换到提案。分别列出文档已经规定的行为、方案假设、待决定的问题和实际测试结果。撤销访问权和终止电脑进程分开判断，原文没有规定的行为保留未知。

## 主动触发与管理

沿用聚焦和追溯。在项目对话用 `#推演` 发起，支持通过稳定引用指定依据。从“已保存视图”的推演分组管理本机当前工作树的草稿和版本，延续原有四项导航。中间画布比较当前行为与提案，右侧展示受影响的条款、证据和未决取舍。沿用[现有连线含义](navigation/projection.md)，用带“假设”文字的临时图层表示推测，退出恢复原选中、位置和缩放。

复用[专属视图](knowledge-to-delivery.md)的步骤、来源跳转和依据变更检查。先用现有场景表达两种方案，检验真实模型能否稳定引用正确条款。现有版本检查不能保证模型解读正确。若结论还依赖代码或运行结果，单独记录对应版本，无法核对时明确标出未实测。查看推演不改项目事实，采纳产品方案和保存个人视图分开。

## 操作流程和文件边界

1. 在对话框用 `#` 选择推演，或以 `#推演` 开头输入问题。蓝图的“发起推演”和“继续推演”可把引用或文件与版本带到项目对话。用户检查并补充问题后发送。
2. 先用 [blueprint_brief](agi-interfaces.md) 定位资料，通过 `blueprint_view_read` 选择空位或读取父版本。模型用 `blueprint_view_preview` 提交结构化草稿，宿主核对项目快照、文件版本及已确认的依据。生成新版本始终保留父版本。
3. 每个工作树在本机最多保留 12 份文件，每份至多 60 KiB、64 个版本，每版至多 12 步。可以重命名、回放、切换版本和对照父版本。归档可恢复，彻底删除前须再次确认。
4. “导出到项目资料”预览后写入包含所有版本的 JSON。导入保留原来的依据摘要，清除保存和采纳状态。采纳当前版本需核对依据、编辑并确认差异，另建一份决策，保留原需求。
5. 引用验收项时核对条款、约束和验收记录。引用整篇或章节时保守地核对文档版本。发生变化后，相关步骤和总论待复核，仍可查阅未受影响的步骤。未纳入验收的运行结果需另行实测。

## 回顾条件

用手机连接和桌面发布各做一次真实模型试验。故意修改一条依据，观察对应结论能否暂停、无关步骤能否继续、用户能否从差异回到原文。出现跨来源表达缺口时再扩展视图协议。
