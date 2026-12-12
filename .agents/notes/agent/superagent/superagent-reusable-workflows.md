---
{
  "schema": "harness-note/2",
  "id": "1f614aa0-aac3-4306-b834-689d1e03dd0c",
  "kind": "decision",
  "lifecycle": "implemented",
  "class": "architecture",
  "created": "2026-11-26",
  "updated": "2026-12-12T05:24:58.730Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/9e09b6ee-a381-4368-94eb-1c5e5b58a9c7",
  "relations": [
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/c1bcc919-261f-433b-b5c1-0cdd06e05014"}
  ]
}
---

# 在 SuperAgent 对话中维护可复用的项目流程

## Problem

每次输入都可以由 SuperAgent 按目标安排多个 Worker。需要固定开发、独立验收和返修规则时，用户希望在另一个对话里继续使用已经验证过的分工。JanusX 将定义保存在本机当前项目中，用户在同一个输入框维护和调用流程。已有的单次编排继续接受自然语言和内联引擎标签。[单次编排](superagent-workflow-orchestration.md)

## 从一次分工到项目惯例

1. **保存。** 用户说「让 Claude 开发，交给 Codex 独立验收」，跑完后说「把这套分工存为『开发验收』」。流程记下角色、引擎、依赖、验收条件和返修规则。本次需求、文件路径和执行结果留在运行记录里。
2. **调用。** 用户在新对话里说「按开发验收流程做登录页」。SuperAgent 读取项目里保存的定义，由运行时按该版本调度。具体改哪些文件、如何验证登录页，交给本轮 Worker 判断。
3. **修改。**「这次额外检查键盘操作」只给本次验收补充要求。「以后验收都检查键盘操作」则更新项目流程，SuperAgent 在对话里说明改了哪一步。新版本从下次运行生效，已经开始的任务继续使用启动时的版本。

## Alternatives considered

### Orca 与 T3 Code 的设计取舍

**Orca 把任务和派发给 Worker 的每次尝试分别追踪。** Run 归集任务和消息，协调 Agent 拆分任务、选工作目录、派发 Worker。一次返修可以沿用原任务身份，再产生新的派发记录。Worker 回报携带任务与派发两个标识，运行时检查归属，对重复回报去重，并拒绝与当前尝试冲突的结果。任务链接可定位当前执行窗口。JanusX 可借鉴这条导航规则：点「验收」找正在做这一步的 Worker，点「上轮失败报告」则始终读到那一轮的原文。[Orca 仓库](https://github.com/stablyai/orca) · [编排协议](https://orca.dev/docs/cli/orchestration) · [回报处理](https://github.com/stablyai/orca/blob/641e6f6362fd52750a013dd955e4286eaeca6dd5/src/main/runtime/orchestration/db/dispatch-context/worker-report-settlement.ts) · [任务定位](https://github.com/stablyai/orca/blob/641e6f6362fd52750a013dd955e4286eaeca6dd5/src/renderer/src/components/terminal-pane/links/handles/terminal-orchestration-task-links.ts)

Orca 的 Bot 首页把需要人回答的事项集中在「Needs you」，同样是等待，等人回答与等 CI 有不同提示。其独立实验 Crew 面板在本次查看的提交中因性能回退而停用。对 JanusX 的启示是复用已有的工作区状态订阅，平时只更新摘要，用户展开时再读报告和执行详情。[Bot 交互](https://orca.dev/docs/bots) · [Crew 面板开关](https://github.com/stablyai/orca/blob/641e6f6362fd52750a013dd955e4286eaeca6dd5/src/renderer/src/components/orchestration-crew/use-orchestration-panel-enabled.ts)

**T3 Code 同时支持临时委派和有版本的固定流程。** 临时委派可以选择另一引擎，用户从对话卡片进入子线程。T3 自己委派的线程可以交互，引擎内部产生的子任务提供只读视图。其实验性 Workflows 允许用户描述流程，由 Agent 编写 TypeScript 定义。步骤结果有检查点，未结束的运行仍需保留对应版本的定义。运行视图把待回答问题和步骤关联起来，用户可以从某一步打开真实线程。JanusX 可借鉴「用对话维护定义、按步骤查看执行」的交互，首版用现有声明式节点表达这些规则。引入脚本、触发器和独立编辑器会扩大执行与恢复边界，可按实际需求分别评估。[T3 Code 仓库](https://github.com/pingdotgg/t3code) · [委派交互](https://github.com/pingdotgg/t3code/blob/571d187ce5a5419edb2b877ee7fa97f2650f3873/docs/user/subagents.md) · [Workflows](https://github.com/pingdotgg/t3code/blob/571d187ce5a5419edb2b877ee7fa97f2650f3873/docs/user/workflows.md) · [步骤与线程界面](https://github.com/pingdotgg/t3code/blob/571d187ce5a5419edb2b877ee7fa97f2650f3873/apps/web/src/components/workflows/WorkflowRunFeed.tsx)

## Decision

| 操作 | SuperAgent 与宿主的职责 |
| --- | --- |
| 新建、从本次计划保存 | SuperAgent 提取各步骤可复用的职责和验收要求。宿主校验 2–8 个节点、依赖、名称和返修上限。从运行保存时核对步骤身份、角色和依赖，保留实际引擎与返修上限。定义写入原子文件，保存回执返回版本和步骤名称。 |
| 按名称运行 | SuperAgent 在当前项目查找定义，提供本次目标和可选的逐步补充。宿主从指定版本生成计划，经插件路由和原有 `work_plan` 提交。每次新任务获得新的 Worker。重试相同输入与计划会返回已有运行，改用另一版本或换掉已提交的计划会得到冲突。 |
| 修改规则 | 「这次验收检查键盘操作」可以随本次调用传入，也可定向补充正在执行的 Worker。「以后都检查」以当前定义版本为前提新增修订。历史版本可读，正在运行的步骤继续使用启动时的规则。 |

桌面宿主按工作区 ID 分开保存定义。每个版本只收录名称、角色、引擎、职责、依赖和返修规则等声明式数据。用户原话、当次工作树、运行目标与交付报告属于运行账本。职责中的自由文本由 SuperAgent 提取，用户可在「查看规则」逐条核对。运行账本的计划键关联定义 ID 和版本，原有运行的状态修订号继续用于暂停、恢复和停止时的并发检查。[项目定义存储](../../../../src/main/janus/superagent/project-workflow-library.ts) · [对话工具与运行](../../../../src/main/janus/superagent/project-workflow-tools.ts) · [输入归属检查](../../../../src/main/janus/superagent/desktop-chat-turn.ts)

### 输入框和执行视图

| 入口 | 已实现的行为 |
| --- | --- |
| 对话输入框 | 可以直接说「按开发验收流程做登录页」，也可以从「＋ → 项目流程」查看规则并选择。选中后，草稿显示流程名称、操作和版本，发送才生效。文件引用、附件和分支定向继续走共用输入框。 |
| `#` 与 `@` | 单次分工沿用相邻任务的内联引擎标签。命名流程调用将每个标签绑定到具体步骤，只覆盖本次引擎。直接发给已有 Worker 时继续使用 `@`。同时选择流程和定向 Worker 会提示用户移除一个目标，保留草稿。 |
| 对话中的计划卡 | 一次性计划可以「存为项目流程」。命名运行显示启动版本和本次目标。步骤按依赖顺序展示，同层可并行的步骤并列，汇合节点注明仍在等待的上游。可以查看当时的规则，并选择当前版进入修改草稿。点击需要人处理的步骤进入同一决策区，其他步骤定位实际 Worker。 |
| 工作台右侧 Workers | 父流程按轮次列出交付，点击历史报告按原始资源打开。子步骤显示上游交接。工作树需要集成时，计划注明等待原因。右栏复用工作台已有的收起、展开和窄窗布局，暂停与停止作用于选中的运行。 |

[项目流程菜单](../../../../src/renderer/src/components/janus/ProjectWorkflowControls.tsx) · [输入框与计划卡入口](../../../../src/renderer/src/components/janus/SuperAgentWorkspace.tsx) · [执行、交接与决策](../../../../src/renderer/src/components/janus/SuperAgentWork.tsx)

## Consequences

命名流程沿用现有 Worker 容量、显式 Git 审批、跨引擎报告交接和重启后人工恢复。开发与验收在不同工作树上并行时，集成目标仍需用户明确。首版支持本机同一项目内跨对话复用，约束为现有引擎支持的依赖图和最多一轮自动返修。[运行规则](superagent-workflow-orchestration.md) · [引擎回归](../../../../tests/unit/superagent-workflows.test.ts)

宿主回归覆盖一次性分工保存、跨对话调用、版本冲突、单次覆盖、禁用引擎和撤回输入。浏览器回归覆盖「＋」菜单、内联双引擎、`@` 直投冲突后保留草稿、从旧运行修改当前规则、按轮次读取报告。[宿主测试](../../../../tests/unit/worker-shortcut-routing.test.ts) · [输入框测试](../../../../tests/unit/conversation-topics-ui.test.ts) · [报告与交接测试](../../../../tests/unit/superagent-work-ui.test.ts)

后续可根据项目中实际复用的频率和需要反复修改的规则，决定是否引入更多条件分支、脚本或独立编辑入口。
