---
id: blueprint-maintenance-review-loop
role: requirement
state: confirmed
progress:
  stage: done
  summary: 旧版审核支持逐项核对提案、写入文档并在原会话继续讨论。
sources:
  - path: .weave/blueprint/documents/assets/requirements-373a503e.md
    at: 旧蓝图提案的审核与继续讨论 · 旧版勾选 8/8
    sha256: 67e07e25c4014c1eb30cfe7b739adf663c84a4059da9641ad902bb9187339e34
inputs:
  - plugins/blueprint/src/ui/NoteReviewPanel.tsx
  - tests/e2e/blueprint-plugin.spec.ts
checks:
  ac-1:
    expect: 右侧对话根据当前有效范围读取 Note 并讨论需求。普通发送不修改 Note。
  ac-2:
    expect: 点击整理后显示生成状态，并根据当前完整讨论和 Note 内容产出待审核文档。成功结果必须包含可转换为文件的提案，自动展示文档，不能仅输出普通聊天回复。独立维护广播丢失仍可交付结果。只有结束事件而没有结果时必须明确报错并允许重新整理。
  ac-3:
    expect: 审核视图提供修改理由、涉及文件、修改后完整正文及前后差异入口。只有用户明确通过后才应用其审核的版本。
  ac-4:
    expect: 生成待审核稿后仍可继续对话，无需先通过、取消或结束任务。发送补充意见使旧批准失效并给出提示，再次整理可生成新的待审核版本。
  ac-5:
    expect: 审核与对话视图之间的纯浏览切换保留当前有效提案。多次讨论、整理和审批保留同一会话上下文。
  ac-6:
    expect: 应用完成后刷新蓝图，仍可继续讨论和整理审批。后续生成采用更新后的 Note 基线，不重复应用旧修改。
  ac-7:
    expect: 生成无变更、失败、取消或源文件过期时显示准确状态，不意外写入，不将旧稿冒充新稿，并允许恢复讨论和重新整理。
  ac-8:
    expect: 当必要 Note 原文与完整讨论可容纳时，辅助代码证据超出预算不得阻断整理。使用可靠模型窗口、消除重复正文，并实际发送预算内内容。未知模型不得按 16K 默认窗口拒绝整理，应用请求体积上限与模型真实容量必须明确区分。真实必要上下文超限应报告各部分规模，不能静默截断或将其他运行时错误误报为 Note 过大。
---
# 旧蓝图提案的审核与继续讨论

旧版对话可以生成待审核稿。切换视图时保留有效提案，源文档变化时提示重新核对。确认写入后基于最新原文继续讨论。该流程暂不纳入蓝图 Plus。
