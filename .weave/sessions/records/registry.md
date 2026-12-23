---
id: sessions-records-registry
role: decision
state: confirmed
inputs:
  - src/main/sessions/session-registry.ts
  - src/main/sessions/handoff-delivery.ts
  - tests/e2e/desktop-session-continue.spec.ts
---
# 终端绑定与历史持久化

一个终端最多绑定一条会话记录。创建时先找已有绑定，拿到原生身份后合并同源记录。写入完成后通知订阅者，退出前刷盘。归档只作用于选中的历史记录，文件检查点已退役。
