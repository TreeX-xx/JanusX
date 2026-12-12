---
{
  "schema": "harness-note/2",
  "id": "cb4d82c5-d02d-4c2e-a761-13f85e204e71",
  "kind": "task",
  "lifecycle": "accepted",
  "created": "2026-10-02",
  "class": "feature",
  "tags": ["blueprint","janus-chat","approval","testing"],
  "relations": [
    {
      "type": "implements",
      "target": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/9c426f18-8b3e-49d7-96d1-36acbe174802",
      "criteria": ["AC-1","AC-2","AC-3","AC-4","AC-5","AC-6","AC-7","AC-8"]
    }
  ],
  "work": {
    "scope": [
      {
        "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
        "paths": [
          "src/main/janus/maintenance/",
          "src/main/llm/chat-orchestrator.ts",
          "src/main/harness/maintenance-bridge.ts",
          "src/shared/ipc/llm.ts",
          "src/shared/janus/maintenance-types.ts",
          "src/renderer/src/stores/blueprint-maintenance.ts",
          "src/renderer/src/components/blueprint/",
          "src/renderer/src/components/janus/",
          "src/renderer/src/i18n/",
          "tests/e2e/",
          "tests/unit/llm/chat-turn-guard.test.ts",
          "tests/unit/blueprint-maintenance-harness-routing.test.ts",
          "tests/unit/blueprint-proposal-context.test.ts",
          ".agents/notes/"
        ]
      }
    ],
    "acceptanceRefs": [
      {"uri":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/9c426f18-8b3e-49d7-96d1-36acbe174802","criterionId":"AC-1"},
      {"uri":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/9c426f18-8b3e-49d7-96d1-36acbe174802","criterionId":"AC-2"},
      {"uri":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/9c426f18-8b3e-49d7-96d1-36acbe174802","criterionId":"AC-3"},
      {"uri":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/9c426f18-8b3e-49d7-96d1-36acbe174802","criterionId":"AC-4"},
      {"uri":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/9c426f18-8b3e-49d7-96d1-36acbe174802","criterionId":"AC-5"},
      {"uri":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/9c426f18-8b3e-49d7-96d1-36acbe174802","criterionId":"AC-6"},
      {"uri":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/9c426f18-8b3e-49d7-96d1-36acbe174802","criterionId":"AC-7"},
      {"uri":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/9c426f18-8b3e-49d7-96d1-36acbe174802","criterionId":"AC-8"}
    ],
    "verification": [
      {
        "id": "V-1",
        "kind": "command",
        "required": true,
        "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
        "cwd": ".",
        "program": "npm",
        "args": ["run","typecheck:strict-unused"]
      }
    ],
    "review": "independent"
  },
  "updated": "2026-12-12T05:40:16.813Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/a09981f4-1a94-42ce-9255-2e1127cfa37b"
}
---

# 蓝图文档审核循环实施

## Goal

落实[持续讨论需求](../requirements/blueprint-review-conversation-loop.md)的 AC-1 至 AC-8，并通过浏览器和真实临时 Note 事务验证闭环。

## Scope

实现采用[主动作栏](../blueprint-dispatch-panel.md)的同栏审核视图与[文件审批](../blueprint-maintenance-approval-gap.md)的宿主预览事务。范围包括控制器整理请求、原文上下文传递、审核呈现与测试；手工编辑草稿和真实供应商质量评估不在本任务范围。

## Acceptance criteria

验收引用为 work.acceptanceRefs 中的 AC-1 至 AC-8。2026-10-02 整理交付契约明确 AC-2 的请求内结果与缺失错误处理，需求文件原始字节 SHA-256 为 388841a6acd53cf402c1722f98e64367fc53d8219153063214349bc1019830cf；AC 编号保持稳定。

## Alternatives considered

直接保留聊天结果能减少修改，但不能交付突出的审核文档。独立聊天引擎会复制流式、模型和错误处理；实现复用控制器传输，并将审核显示状态与讨论历史分开。具体交互取舍由上述两篇决策持有。

## Verification

2026-10-02 整理结果交付：6 文件 87 项单元测试通过，命令为 `npx vitest run tests/unit/blueprint-maintenance-harness-routing.test.ts tests/unit/llm/chat-turn-guard.test.ts tests/unit/blueprint-maintenance-changeset.test.ts tests/unit/maintenance-bridge.test.ts tests/unit/maintenance-harness-apply.test.ts tests/unit/blueprint-maintenance-service.test.ts`。覆盖请求结果先于结束事件、空结果携带原因、不可写字段提前拒绝，以及真实临时 Note 的 Acceptance criteria 修改、预览零写入与批准后字节一致。严格类型检查、8 个变更源码文件 ESLint 通过。

故障分析确认传输缺少请求内提案交付凭据、空结果解释被丢弃、features 生成要求与 Note 写入层冲突。未取得用户那次模型响应，不能断言其实际返回空列表；测试通过故障注入验证上述缺陷，不代表真实供应商已复现。

浏览器 `blueprint-maintenance.spec.ts` 首轮 20 项通过，新增的等待 61 秒和审核依赖异常两项分别单独通过，累计 22 项。测试覆盖独立广播丢失仍展示文件、结束事件缺少结果时显示错误并重试成功、超过一分钟仍等待并最终展示、依赖解析异常可见，以及持续讨论和两轮审批。IPC 与模型采用替身，文件写入真实性由上述临时 Note 集成用例验证。

最终严格类型检查、生产构建、9 个变更源码的 ESLint 与差异空白检查通过。Note 检查遍历 221 文件，仅 dsh-integration.md 的 6 项既有错误，未将全库检查记为通过。

2026-10-02 未知窗口检查：下列五文件命令共 71 项通过。proposal-context 按反馈的 143、2354、2、91、8917 tokens 和 4096 格式预留复现未知 Gemini 别名输入，检查完整内容获准、已知 16K 仍拒绝、未知模型应用上限准确标识。harness-routing 使用约 9K 中文原文、2.3K 对话及 240KB 辅助证据，经真实预算器、临时 Note 预览和批准写入，断言正文完整保留；模型生成仍为替身。真实供应商容量和生成质量未验证。本次未重跑浏览器测试，已有浏览器证据见下文。

`npx vitest run tests/unit/blueprint-proposal-context.test.ts tests/unit/blueprint-maintenance-harness-routing.test.ts tests/unit/blueprint-maintenance-service.test.ts tests/unit/blueprint-maintenance-changeset.test.ts tests/unit/maintenance-harness-apply.test.ts`

严格类型检查、生产构建与 proposal-context.ts 的 ESLint 通过；测试文件被项目 ESLint 配置排除。全库 Note 校验检查 221 文件，仅 dsh-integration.md 的 6 项既有错误，未计为全库通过。

2026-10-02 预算修复：下列 5 个文件累计 70 个不同用例通过；全套 69 项通过后，新增临界窗口用例并复验 proposal-context 和 harness-routing 共 37 项通过。proposal-context 使用真实 ChatSessionRuntime 复现“小中文 Note + 240 KB 代码”超限，检查辅助材料取舍、完整原文和早期约束保留、已知自定义模型窗口回填、系统与 schema 预算、真实超限诊断及非预算异常透传。harness-routing 从真实临时 Note 原文经过预算、结构化提案、文件预览与批准写入，验证超大辅助证据不会阻断闭环。先前将 buildContext 直接 mock 为抛错，只验证拒绝分支，未覆盖真实消息布局，是该回归遗漏的测试原因。

```text
npx vitest run tests/unit/blueprint-proposal-context.test.ts tests/unit/blueprint-maintenance-harness-routing.test.ts tests/unit/blueprint-maintenance-service.test.ts tests/unit/blueprint-maintenance-changeset.test.ts tests/unit/maintenance-harness-apply.test.ts --silent
```

预算修复同时复验 blueprint-maintenance.spec.ts 的 18 项浏览器流程，全部通过，包含继续讨论、重新整理、两轮应用、取消和重试。最终 typecheck:strict-unused、build、三个变更源码文件的 ESLint 和 git diff --check 通过。全库 Note 校验仍仅报 dsh-integration.md 的 6 项既有错误。浏览器仍使用 IPC 与模型替身；预算与文件事务由上述真实运行时集成测试覆盖，真实供应商尚未调用。

2026-10-02：相关单元测试累计 72 个不同用例通过。六文件首轮 71 项通过；新增原文竞态和预算用例后，maintenance-harness-routing 与 chat-turn-guard 共 39 项复验通过。真实临时 Note 测试覆盖旧预览失效、再次生成、连续两轮预览与批准、写入字节一致、第二轮原文和哈希更新，以及上下文读取后源漂移与预算失败零写入。

```text
npx vitest run tests/unit/blueprint-maintenance-harness-routing.test.ts tests/unit/maintenance-harness-apply.test.ts tests/unit/llm/chat-turn-guard.test.ts tests/unit/janus-chat-conversations.test.ts tests/unit/blueprint-bulk-approval.test.ts tests/unit/blueprint-maintenance-service.test.ts
```

38 项浏览器用例全套通过，覆盖两条讨论整理审批循环、纯浏览保留预览、整理不增加问答历史、失败重试、取消与无变更、部分批准、过期源、工作区切换，以及 1440×900 和 1280×720 下长文滚动后输入框与切换入口可达。浏览器运行生产 React 和控制器，模型及 IPC 使用测试替身。

```powershell
$env:NO_PROXY='127.0.0.1,localhost'
$env:JANUS_E2E_PORT='41908'
npx playwright test tests/e2e/blueprint-maintenance.spec.ts tests/e2e/blueprint-workbench.spec.ts tests/e2e/project-conversation.spec.ts --workers=2
```

## Results

2026-10-02：实现与自动化闭环完成。typecheck、typecheck:strict-unused、build 与 i18n:check 通过；变更源码 ESLint 无错误，JanusChat 既有圆桌文案有 4 项中文硬编码警告，测试文件按仓库配置不参与 ESLint。git diff --check 无空白错误。全库 Note 检查仍受 dsh-integration.md 的 6 项既有格式错误阻断，本任务的四篇 Note 单独无结构或链接错误。

1280×720 的审核截图已人工检查，完整正文、差异与批准操作可读，输入框保持可见；两种尺寸的长文滚动和顶部切换由浏览器断言验证。真实模型供应商未调用，不能据测试替身推断生成质量。审核展示完整待写入 Markdown，用户通过继续对话修订草稿。

## Progress

Historical delivery statements remain in this document; no v2 execution receipt is asserted.

## Evidence

Original source: Git e433bb8627150126b782a301352da05e2149c18b:.agents/notes/2026-10-02-blueprint-review-implementation--cb4d82c5.md. See docs/migrations/note-v2.json for the raw-source hash and historical execution.

## Handoff

Main Agent owns this Task. Reassess scope, fixed acceptance sources and verification before any new run. Preserve independent-review obligations; subagents read only.
