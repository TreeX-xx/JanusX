---
id: agent-superagent
role: module
state: confirmed
dependsOn:
  - agent-models
inputs:
  - plugins/superagent/src/entry.ts
  - src/main/janus/superagent/desktop-service.ts
---
# SuperAgent 与受管 Worker

可选的 SuperAgent 插件协调多个项目的输入、工作项和 Worker。

[主动思考](advice.md)说明如何开启提问、明确异常和交付遗漏的分析。工作卡展示依据与建议，回答和操作由用户决定。

[自主协作调研与后续设计](autonomy.md)记录了 DeepSeek 原型的参考范围、派工故障与修复、Watchdog、蓝图 Plus 联动和待讨论的自动执行权限。

[接入项目知识](project-knowledge.md)说明如何独立使用 SuperAgent，如何在同一开关下使用脉络、蓝图 Plus 简报和推演，以及怎样确认进度和验收更新。

[并行处理与动态分工](parallel-processing.md)记录连续输入、独立追问、指定结果汇总、后台任务和运行中调整的行为及验收结果。

[Worker 完成后的原生回复与卡片收纳](worker-results.md)说明桌面工作区的完成卡行为，包括新任务加入时的让位顺序、实例回收后保留最后一组卡片，以及「最近完成」与「已有记录」的分工。

[长期任务续接与多项目协作](continuity.md)说明跨项目查找、版本对照、继续或交接原工作、工作组确认和依赖放行。

[插件独立升级](independence.md)说明首次配套升级、可随插件更新的编排规则、宿主保留的执行权限和换包验证。

[长对话中的回忆与容量](long-context.md)记录压缩后的原文检索、修正核对和预算验证。[主引擎方案](engines.md)说明 Janus 与 Codex 的职责和接入条件。

## 工作归属与恢复
<!-- weave: architecture id=structure -->

输入落盘后，调度器按项目、容量和工作环境分派。桌面提供审批、目录和预览，执行引擎投递到对应线程。重启后先检查记录和实例状态，有副作用的步骤等待明确继续。
