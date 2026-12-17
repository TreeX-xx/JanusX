---
id: sessions-records-transcripts
role: decision
state: confirmed
inputs:
  - src/main/sessions/transcript-snapshot.ts
  - src/main/sessions/transcript-kernel.ts
---
# 从原生转录还原回合

扫描器按引擎能力选择文件或数据库。JSONL 以固定长度快照逐条读取，跨块保留完整字节后解码。工具事件、推理和注入上下文不计为用户问答。总回合数按所有有效记录计算，详情限制最近回合和字符数。

## 去重和身份
<!-- weave: architecture id=identity -->

Codex 优先使用 response_item 源记录，避免叠加 event_msg 镜像。只排除格式匹配的指令头。Claude 过滤元数据与旁路记录。用引擎、原生身份和来源归并，分支与子会话独立处理。
