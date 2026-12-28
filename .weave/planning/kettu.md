---
id: planning-kettu
role: idea
state: draft
---
# 从 Kettu 看 JanusX 的分叉、并发与项目 Skills

2026-12-26，参考 [Kettu v0.1.109](https://github.com/KettuAI/Kettu/tree/v0.1.109) 和[会话说明](https://www.kettu.sh/docs/sessions/sessions/)。面向在多个项目间切换、在长对话中探索多种实现、需要跟进并行任务的个人开发者。

用户关注三件事。能从历史节点试另一条路线，能看懂一次请求背后的并行工作，能按项目控制助手可用的 Skills。并发分两个方向推进。用户已确认把[单会话并行进度与子智能体对话](../workbench/conversation/agent-monitor.md)内置到 JanusX，增强 SuperAgent 调度单独评估。用户将[原生会话分叉与汇合审查](../workbench/conversation/fork.md)列为本轮第一项。已在本地 Codex、Claude Code 和 OpenCode 会话中实现，使用范围与验收记录见该需求。同日确认项目 Skills 和 MCP 一起开发，使用相同的管理机制和交互。其余方向仍是讨论草案。

## 第一项　原生会话分叉

例如第 30 轮已实现方案 A，希望从第 12 轮另试方案 B。在回复菜单提供分叉入口，显示起点、目标引擎与工作目录。新会话保留到第 12 轮结束，记录来源会话和轮次。原会话继续保留，双方能互相定位、独立归档。已有侧聊适合临时追问，分叉适合需要保留、继续开发和比较的路线。

- 先核对各引擎能否从已完成轮次创建独立、可续接的原生会话。能指定历史轮次就提供选点，只能从最近一轮继续时明确标注。分叉点之后的消息、待执行任务和待审批请求仍归原会话。跨引擎传递上下文摘录属于会话交接，单独评估。
- 对话起点和代码起点分别展示。共用目录会看到当前文件，两个会话的修改也会互相影响。需要隔离时从明确的 Git 基线创建 Worktree。没有当时的快照就不能承诺恢复当时的文件。
- 汇合前可对比两条路线的结论、文件差异与测试证据，把选中的结论带回主会话草稿。SuperAgent 可以协助整理取舍，代码合并需另行确认。

复查入口见[原生会话](../workbench/conversation/native-chat.md)、[会话续接](../sessions/records/resume.md)、[工作树合并](../workspace/worktrees/lifecycle.md)及 `src/main/terminal/` 中的 `codex-side-chat.ts`、`claude-side-chat.ts` 和 `opencode-conversation.ts`。

## 单会话也能并发，分开解决观察与调度

Kettu 的分屏能并排打开多个会话，手动子会话也可以独立对话。它还能显示引擎在一次请求中自动创建的子智能体。看板、后台任务和工作流步骤又有各自的执行范围。屏幕上的窗口数无法说明有多少任务正在并行。同一条用户对话下可以有多条执行记录。

**单会话并行进度与子智能体对话**　2026-12-26 用户确认内置到 JanusX，按 CLI 的原生能力适配。Codex、Claude Code、OpenCode、DSH 和 Antigravity 在「执行计划」原位显示可验证的子任务。点开可看对话和工具过程，引擎允许时可直接补充或追问。Pi 暂无相应的原生通道。范围与验收见[原生子会话](../workbench/conversation/agent-monitor.md)。文件冲突提示留待评估。

**SuperAgent 多并发机制**。沿用现有[并行处理](../agent/superagent/parallel-processing.md)和[并行视图](../agent/superagent/parallel-view.md)，把同一会话内的并行分析、受管 Worker、引擎原生子智能体和后台命令分别显示。一个 Worker 启动多个子智能体时保留父子关系，例如 4 个 Worker 下有 5 个子智能体，调度容量仍按 4 个 Worker 计算，底层资源消耗另列。

- 派发前展示任务依赖、输入与预计写入范围。明确每个等待项受哪条依赖、并发上限或文件冲突影响，能并行的部分先跑。动态加任务时重新检查影响范围。
- 执行中可以调整未启动任务的优先级，追加独立审查，或明确要求调整方向。换引擎时从检查点交接已验证事实、剩余工作和风险。只向有关分支同步带版本的需求与决定，避免中间猜测进入长期知识。
- 汇合时保留结果、文件改动、证据、未覆盖项与阻塞原因。实际重叠时间可以从事件计算，节省时间需要串行对照。稳定的分工可再沉淀成工作流。

普通会话由 JanusX 直接展示引擎提供的执行记录。SuperAgent 负责自己的规划、派发和汇合，两者可以独立使用。实现线索包括 `topicScheduler.ts`、`plugins/superagent/src/planning.ts` 和 `src/main/janus/superagent/parallel-plan.ts`。

## 每个项目单独管理 Skills 和 MCP

在[Skills 与 MCP](../workbench/skills-mcp.md)已有用户、项目、插件来源和授权的基础上，增加项目级选择。默认继承全局，可选「仅启用所选」或「排除所选」。预览最终可用项，并解释每项来自哪里、在哪一层被排除。同名 Skill 按来源和稳定标识区分。

- 让 JanusX 管理的候选列表、提示注入和实际读取使用同一策略。项目、引擎、角色、任务逐层收窄可用范围，不能借此扩大原有授权。切换或并行打开项目时各自生效，不移动全局文件。
- 对原生 CLI 自行扫描的目录，逐引擎核对能否隔离。不能控制的来源标注实际边界，避免界面显示禁用而用户误认为 CLI 也无法访问。
- 已采纳的范围见[项目规则](../workbench/skills-mcp.md)。Janus 插件 Skills 与用户级 MCP 使用相同的规则和变更预览。SuperAgent 的角色差异仍留待后续评估。实现入口见 `src/main/local-integrations/service.ts` 和 `src/main/plugins/service.ts`。

## 何时回顾

建议用一条真实长会话试验「从历史回复分叉试另一种实现 → 观察原生并发 → 带回结论」。同时验证同仓库多会话不会混入彼此的事件，两个项目的 Skills 互不影响。收集任务等待原因和冲突案例，再决定接入引擎与后续调度改动范围。

首轮调研还提到集中处理待决事项、非阻塞汇报、结构化选项、按 Git 基线检查 Worker 写入范围、产物版本与批注、上次查看后的变化、关联 Weave 证据、结合额度安排任务以及审查工作流升级差异。作为后续候选保留，涉及审批的动作仍遵循原有授权。

## 已放弃的方向

2026-12-26，用户认为长对话导航中为每轮消息自动生成短标题的实用价值有限，决定放弃这一功能。后续不再主动跟进或推荐。原调研依据见[默认设置](https://github.com/KettuAI/Kettu/blob/v0.1.109/src/shared/settings.ts#L1443-L1451)、[触发条件](https://github.com/KettuAI/Kettu/blob/v0.1.109/src/renderer/src/features/session/outline/use-outline.ts#L147-L161)、[标题缓存](https://github.com/KettuAI/Kettu/blob/v0.1.109/src/agent-host/sessions/thread-pages.ts#L1085-L1131)和[模型选择](https://github.com/KettuAI/Kettu/blob/v0.1.109/src/agent-host/outline-titles.ts#L22-L105)。
