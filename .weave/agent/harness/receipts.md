---
id: agent-harness-receipts
role: decision
state: confirmed
inputs:
  - src/main/harness/task-adoption.ts
  - src/main/ipc/harness-handlers.ts
  - tests/unit/harness-s9-acceptance.test.ts
---
# 任务采纳与历史回执

圆桌纪要或讨论只有被明确采纳后才形成执行范围。历史契约保存引用和验收编号，执行结果按运行身份核对。重复提交、同一摘要的并发替换和跨宿主读取都必须保留原始证据。
