---
id: knowledge-assistant
role: requirement
state: draft
progress:
  stage: active
  summary: 已有个人资料、对话上下文和记忆入口，仍需串联无工作区问答、来源引用与授权流程。
sources:
  - path: .weave/blueprint/documents/assets/requirements-373a503e.md
    at: 个人助手的能力与入口 · 旧版勾选 0/5
    sha256: 67e07e25c4014c1eb30cfe7b739adf663c84a4059da9641ad902bb9187339e34
inputs:
  - src/renderer/src/right-tools/registry.ts
  - src/shared/ipc/llm.ts
  - src/main/personal-profile/chat-context.ts
  - src/main/knowledge/personal-memory-forgetting.ts
checks:
  ac-1:
    expect: Each of the five areas is demonstrable inside the Janus Chat pane without opening any other surface.
  ac-2:
    expect: No-workspace sessions answer personal questions with citations。project answers keep workspace filtering with zero leakage between scopes.
  ac-3:
    expect: Memory save and forget both trigger through natural language and complete through Inbox review plus audit.
  ac-4:
    expect: Supporting surfaces show state only and initiate no privileged action on their own.
  ac-5:
    expect: Any scope cut follows the recorded priority order with the cut area named in the change record.
---
# 个人助手的能力与入口

明确用户希望助手记住什么、能在哪些工作区调用，以及何时应先询问。个人来源和工程上下文独立授权。外部方案只作参考，产品能力按本地实现验证。
