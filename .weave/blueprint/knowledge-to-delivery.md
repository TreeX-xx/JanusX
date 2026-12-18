---
id: blueprint-knowledge-to-delivery
role: requirement
state: draft
progress:
  stage: active
  summary: 已接通脉络原文、进度、验收与追溯。日常讨论和工程实施已在两个客户端做隔离演练，仍需验证跨会话接续、可选计划视图和跨领域场景。
rules:
  - blueprint-shared-knowledge
sources:
  - path: .weave/blueprint/documents/assets/requirements-373a503e.md
    at: 从原始资料到工程验收 · 旧版勾选 0/14
    sha256: 67e07e25c4014c1eb30cfe7b739adf663c84a4059da9641ad902bb9187339e34
inputs:
  - plugins/blueprint/src/ui/weave/work.ts
  - plugins/blueprint/src/ui/weave/model.ts
  - tests/unit/weave-blueprint.test.ts
  - tests/e2e/blueprint-plugin.spec.ts
  - plugins/blueprint/src/ui/weave/Board.tsx
  - plugins/blueprint/src/ui/weave/Reader.tsx
  - plugins/blueprint/src/ui/plus.tsx
checks:
  ac-1:
    expect: 首期演练中原件与知识按工程模块统一管理，跨模块引用或重复导入同一资料不会新增原件或重复需求。撤销引用后，所属模块仍可找到原件。提供冲突版本时能定位两版依据，未确认的建议不改变有效结论。
  ac-2:
    expect: 在单个 Agent 的一次工程变更中，能从原需求追到修改理由、代码和验证结果。只验证一个条件时，另一个条件仍显示待验证。
  ac-3:
    expect: 项目不填任何日期也能识别可开始、受阻及待验证的工作。依赖缺失或成环可定位，AI 推荐不会触发派工。
  ac-4:
    expect: 无验收条件的需求也有卡片。共用决策能反查需求，只有明确的模块依赖形成架构依赖线。从蓝图和需求卡片可打开同一主题，切换视图后可返回原文位置。来源有并发修改时旧提案不能覆盖新内容。
  ac-5:
    expect: 可选计划视图能分别处理无日期、只有里程碑和部分已排期三种项目。隐藏甘特图不会丢失工作、依赖或已确认日期。
  ac-6:
    expect: 扩展验证时，通过两个领域的样例展示不同专属视图。修改一次原文后，重新打开相关视图即可看到一致的变化，无需手动同步副本。
  ac-7:
    expect: 在没有 Task 文件的样例项目中，用户仅用自然语言提出跨会话的复杂改动。实施、补验和蓝图状态查询均能完成，项目中未生成 Task 或替代性的派工文件。
  ac-8:
    expect: 同一主题先后经历发散讨论、确认需求和部分验证。临时猜测不入库，值得保留的未决内容保持草稿。确认和交付时分别更新对应原文，无需用户提醒。无新事实时文件保持不变。
  ac-9:
    inputs: [src/main/llm/chat-orchestrator.ts, plugins/workflowx/upstream/workflowx-release.json, tests/unit/llm/chat-turn-guard.test.ts]
    expect: 面对“免扫码”反馈，智能体能指出隐含假设，提出有取舍的替代设计并主动追问关键边界。用户未采纳的建议不进入有效需求，已经回答的问题不无故重复。
  ac-10:
    expect: 用户明确要求只讨论时，智能体可以提出建议、质疑和追问，但不写文件。写入受阻或中途恢复时，能区分已保存结论、未保存建议和未验证内容。
  ac-11:
    expect: 在 JanusX 中安装并启用脉络插件，确认获准的项目会话能调用其 MCP。智能体通过 MCP 更新一条需求后，蓝图刷新能定位同一工作树、同一 Note 和最新内容。再从蓝图确认一次修改，智能体重读原文能看到同一变更，无需复制或重新导入。
  ac-12:
    expect: 分别验证脉络未安装、被禁用、MCP 不可用和版本不兼容。蓝图说明受影响的操作和恢复办法，不绕过依赖写入或误报成功。恢复后重新核对当前工作树与原文版本，旧预览不能覆盖期间的修改。
  ac-13:
    expect: 不启动蓝图内置对话、审核或模型调用，用户可在延续 JanusX 主题与控件的工作台从模块总览聚焦节点、查看明确关联、沿需求路径打开并收藏文档，再逐级回到原选中位置。键盘和窄屏均可操作，颜色之外有文字或形状提示。个人布局和收藏不改变项目原文。
  ac-14:
    inputs: [src/main/llm/chat-orchestrator.ts, plugins/workflowx/upstream/workflowx-release.json, tests/unit/llm/chat-turn-guard.test.ts]
    expect: 用户不提指令、Skill 或工程标准时，智能体对明确的小改动直接执行，保留无关修改。涉及多个模块的修复覆盖必要分支，每处差异可追溯到需求或约束。沿用项目约定与现有模块，按风险复用或补充测试，交付前自检并如实区分已验证、未运行和仍有缺口的部分。
---
# 从原始资料到工程验收

用户提供需求或反馈，智能体澄清边界并检索已有主题。确认后更新同一份原文，关联实现和验证方式。下一次会话可以从未通过的条件接续，用户在蓝图查看同一状态。

## 无日期的工作顺序
<!-- weave: decision id=order -->

前置工作未完成时显示具体阻塞项。引用丢失、依赖成环或证据不可用时显示待核实。验收失败指出待修内容，输入变化要求重新验证。只有存在可靠日期且用户需要时再考虑时间视图。

## 按工程问题生成专属视图（草案）

AC-6 优先探索由 Agent 根据用户的问题和工程资料设计新的图形与交互。用户可以继续用自然语言调整，也能手动修改、保存个人视图。已有组件可以复用，视图形式保持开放。

- [移动端连接](../remote/mobile/android.md)适合推演事件。切换扫码邀请过期、断线或撤权，分别观察手机操作权、终端输出和电脑进程，点选结果回到对应的验收条件。
- [桌面发布](../desktop/release/module.md)适合追踪产物。选择安装包或签名插件，沿各自的发布路径反查构建输入和验证依据。

建议由脉络按需提供原文引用，蓝图负责展示与交互。个人视图只保存显示规则、引用和用户调整。资料变更时刷新对应内容，保留布局。原文未规定的行为标为待确认，引用失效时标出缺口。调整视图不改工程事实。
