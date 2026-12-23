---
id: knowledge-profile-needs
role: requirement
state: draft
progress:
  stage: active
  summary: 已实现习惯聚合、记忆修正与遗忘，持续更新画像及跨场景隔离仍需完善。
sources:
  - path: .weave/blueprint/documents/assets/requirements-373a503e.md
    at: 习惯画像与用户控制 · 旧版勾选 0/7
    sha256: 67e07e25c4014c1eb30cfe7b739adf663c84a4059da9641ad902bb9187339e34
inputs:
  - src/main/llm/chat-orchestrator.ts
  - src/shared/janus/persona.ts
  - tests/unit/llm/janus-agent-ports.test.ts
  - src/main/knowledge/habit-aggregator.ts
  - src/main/knowledge/personal-memory-correction.ts
  - tests/unit/knowledge/user-persona-cards.test.ts
checks:
  ac-1:
    expect: A fresh session states stable user preferences with every claim clickable back to its fact or observation source.
  ac-2:
    expect: Recent-activity questions answer from the event timeline with expired events absent and the working set rolling.
  ac-3:
    expect: A changed habit archives its predecessor with a version bump plus audit, and recall labels the succession without dual guidance.
  ac-4:
    expect: Frequency aggregation, timelines, and BM25 retrieval work model-less while Inbox stays unflooded under observable derivation metrics.
  ac-5:
    expect: Nothing personal surfaces to team, remote, or notification channels before explicit publish, and forget leaves no recall residue with audit to prove it.
  ac-6:
    expect: "`janus-agentX` stays product-neutral: no persona/habit/episode types in `agent-core` / `chat-core`, only a generic optional recall filter。all personal storage, fusion, UI, and privacy logic lives in JanusX."
  ac-7:
    expect: Cards hold layout, reduced motion stays clean, typecheck passes, and tests cover promotion, decay, succession, TTL harvest, and post-forget silence.
---
# 习惯画像与用户控制

用户可以查看记忆依据，确认、修正或遗忘候选内容。工程间复用限于允许的个人习惯，不让项目事实和私有路径泄漏到其他项目。
