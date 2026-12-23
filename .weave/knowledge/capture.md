---
id: knowledge-capture
role: decision
state: confirmed
inputs:
  - src/main/knowledge/memory-domain-policy.ts
  - src/main/knowledge/memory-domain-controls.ts
  - tests/unit/knowledge-transcript.test.ts
---
# 个人证据如何进入处理队列

CaptureInbox 在入队和重放时都核对采集策略。工程会话里的用户陈述只有在画像与 inferEngineeringHabits 同时开启时才可作为习惯证据。模型推断先进入候选，须能追溯到原始陈述。
