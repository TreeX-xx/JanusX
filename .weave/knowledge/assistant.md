---
id: knowledge-assistant
role: requirement
state: draft
inputs:
  - src/renderer/src/right-tools/registry.ts
  - src/shared/ipc/llm.ts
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
