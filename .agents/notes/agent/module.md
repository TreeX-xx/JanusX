---
{
  "schema": "harness-note/2",
  "id": "95ec5f71-33e3-4f71-aa05-d3e725c33b10",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-09-26",
  "class": "architecture",
  "tags": ["agent","harness"],
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/b2e7f160-2d77-4cc4-8828-b9cf3e5d931a",
  "relations": [],
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/llm/chat-orchestrator.ts","role":"entry"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/llm/janus-agent-ports.ts","role":"implementation"},
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/agent/runtime/shell-runtime.ts",
      "role": "implementation"
    }
  ],
  "updated": "2026-12-12T18:02:53.214Z",
  "moduleState": "partial"
}
---

# Janus 对话与执行

## Responsibility

让普通 Janus 对话使用模型、工程工具、会话上下文和审批。宿主负责桌面资源与事件传递，共享引擎负责一轮对话的执行。

## Design

[聊天编排器](../../../src/main/llm/chat-orchestrator.ts)处理请求、取消和流式事件，通过[宿主端口](../../../src/main/llm/janus-agent-ports.ts)向共享引擎提供工作区与工具。[工具按需加载](ideas/on-demand-tool-loading.md)在授权后生成索引，按模型实际收到的工具定义计算上下文预算。模型限制来自[模型目录与连接](models/module.md)。工作过程和工具结果交给[消息界面](../workbench/conversation/module.md)呈现。

[SuperAgent](superagent/module.md)在获准项目中协调 Worker。[圆桌](roundtable/module.md)组织多席位讨论和只读取证。两者均由可选插件提供入口，普通对话可以独立运行。

[Task 契约与运行记录](harness/module.md)维护采纳、历史和回执。桌面旧 Task 执行器已退役，阅读 Task 或发起讨论不会自动获得执行权限。

## Planned direction

圆桌纪要如何交接给 SuperAgent 仍属[讨论中的设计](roundtable/ideas/roundtable-runtime.md)。现有执行范围以各模块的授权和实际工具为准。

## Acceptance criteria

以下保留 2026-09-26 文档整理的验收原文与勾选状态，供旧 Task 引用；其中篇数是当时快照，不是当前模块大小，新增工作也不强制改写历史 parent。

- [x] AC-1: 本域 29 篇直接子全部携带有效 parent，执行闭环检索收敛。
- [ ] AC-2: legacy 双件保持计划与执行先后关系，不二合一。
- [ ] AC-3: PI 两篇反转关系保留，不判重复。
