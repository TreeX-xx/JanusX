---
id: sessions-records-registry
role: decision
state: confirmed
inputs:
  - tests/unit/external-session-scanner.test.ts
  - src/main/sessions/session-registry.ts
  - src/main/sessions/handoff-delivery.ts
  - tests/e2e/desktop-session-continue.spec.ts
---
# 终端绑定与历史持久化

一个终端最多绑定一条会话记录。创建时先找已有绑定，拿到原生身份后合并同源记录。写入完成后通知订阅者，退出前刷盘。归档只作用于选中的历史记录，文件检查点已退役。

旧版 Codex 输入预测可能让临时线程覆盖原记录，导致已完成回合后多出空的中断回合，标题与记录路径丢失。历史扫描只在终端原生绑定唯一、时间匹配、工作目录和存储位置一致，且原生记录文件能确认线程身份时恢复。保留原记录和回合，遇到重复归属、分支或已切换的会话则跳过。
