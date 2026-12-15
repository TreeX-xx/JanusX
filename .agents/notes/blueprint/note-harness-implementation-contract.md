---
{
  "schema": "harness-note/2",
  "id": "537de6bf-7fb0-585f-99a8-531fcae192ed",
  "kind": "decision",
  "lifecycle": "archived",
  "created": "2026-09-16",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/e7c03317-8bb8-4d1d-a1b2-832be6c5a3c5",
  "class": "architecture",
  "extensions": {
    "r6Organization": {
      "sourcePath": ".agents/notes/2026-09-16-agent-note-note-harness-agent--537de6bf.md",
      "sourceHash": "9497dc7165aa16560f9a5dcf6428480aa4091bf6d8bc43284d08acebc62e44bc",
      "originalBodyHash": "31b814a5f940731b3ada8e1c962e56c6f585d0b63940f09ea8c89f1b6eacb122",
      "category": "formal",
      "reason": "Retains the source decision in proposed lifecycle; body documents 统一 Note Harness 的实施契约与 Agent 交接. No age-based archival.",
      "edits": [
        "Rebased Markdown destination: ../../../../../WorkFlowX/standards/harness-note/1/execution-persistence.md -> ../../../WorkFlowX/standards/harness-note/1/execution-persistence.md",
        "Rebased Markdown destination: 2026-09-16-roundtable-chat-harness-loop.md#当前实施状态与下一步 -> ./2026-09-16-roundtable-chat-harness-loop--f8f6586b.md#当前实施状态与下一步",
        "Rebased Markdown destination: ../note://62b44166-82f0-41ff-838d-e2b02388ed06/a25708f4-6a09-4c18-a3d2-e0e02be42885 -> ../../../janus-agentX/.agents/notes/implemented/architecture/2026-09-19-harness-profile-namespace.md",
        "Rebased Markdown destination: ../../implemented/architecture/2026-09-19-desktop-delegated-modes.md -> ./2026-09-19-desktop-delegated-modes--fbac0251.md",
        "Rebased Markdown destination: ../../implemented/architecture/2026-09-18-harness-s9-readiness.md -> ./2026-09-18-harness-s9-readiness--28ce4fe4.md",
        "Rebased Markdown destination: ../../implemented/architecture/2026-09-18-harness-s9-readiness.md -> ./2026-09-18-harness-s9-readiness--28ce4fe4.md",
        "Rebased Markdown destination: 2026-09-16-roundtable-chat-harness-loop.md -> ./2026-09-16-roundtable-chat-harness-loop--f8f6586b.md",
        "Rebased Markdown destination: 2026-09-16-unified-note-blueprint-harness.md -> ./2026-09-16-unified-note-blueprint-harness--1b210a76.md",
        "Removed redundant Agent Note title prefix",
        "Removed lifecycle duplicated by frontmatter"
      ],
      "baseline": {
        "revision": "d59d9a8808cf2e3a2f02520144d8371a20ebdf56",
        "path": ".agents/notes/proposed/architecture/2026-09-16-note-harness-implementation-contract.md",
        "sourceHash": "94a009056f577174ff564fffe8345f3a0a94d2e9afdebbbe0038700b968379c6",
        "originalBodyHash": "abd1f84b9747452a65aaaf4a8ba2f8e58f95d5c3a2526f8baec5a9cbbc13702f"
      }
    }
  },
  "updated": "2026-12-12T05:34:14.308Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/f12d99b4-c116-48dc-96d9-e3ac74ae41cd",
  "disposition": {"reason":"旧桌面执行、蓝图原型和第一版接入方案已由工作树内的官方插件与 harness-note/2 接替。保留历史设计理由和既有验收条款。"}
}
---
# 第一版 Note Harness 与回执契约

本文是第一版设计的提案及验收输入。JanusX 现行写入规则以仓库固定的 [harness-note/2](../../../standards/harness-note/2/standard.md) 为准。旧 bundle、回执和 C4 条款仍按当时的输入解释，接入验证见[接入记录](workflowx-v2-adoption.md)。

## Problem

多宿主同时维护任务和执行证据时，需要区分可携带结果与本机执行权。

## Decision

### C4 收据、覆盖率与落地

早期契约将执行状态写入 Task，将收据保存在所属仓库。运行记录、租约和聊天保留在本机。旧收据按当时的规范和固定输入核验，文档移动不能刷新其有效性。现行格式见[仓库标准](../../../standards/harness-note/2/standard.md)。

## Alternatives considered

把本机运行目录作为共享证据会丢失跨 checkout 的可读性。仅保存完成标记又无法核对验收与来源。

## Acceptance criteria

- [ ] 接手 Agent 能按 S1–S9 确定范围、依赖、文件和检查，不需从聊天历史猜测当前选定方案。
- [ ] C1–C6 能转为共享 schema、类型、状态测试和错误 fixture；实现不引入第二套计划真源或重复 afterMarkdown。
- [ ] 三篇文档对包边界、closeout、任务合同、执行状态和 Hybrid 移除保持一致；相对链接有效，拟新增项不冒充现有实现。
- [ ] 实施时 F01–F12 和各仓库相关现有检查实际通过；未执行的桌面/宿主检查明确列为未验证，不能以文档校验替代运行结果。

## Consequences

保留原始编号和历史执行证据。原设计细节可在 Git 提交 `fed506c40eb46dbf8d7180ceb7c336448481341e` 的同路径读取。当前接入边界见[格式兼容记录](workflowx-v2-adoption.md)。
