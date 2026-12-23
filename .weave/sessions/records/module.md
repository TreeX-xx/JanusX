---
id: sessions-records
role: module
state: confirmed
dependsOn:
  - workspace
inputs:
  - src/main/sessions/transcript-snapshot.ts
  - src/main/sessions/session-registry.ts
---
# 会话记录与恢复

将本机与远端引擎历史映射为可搜索的会话列表，按需读取回合正文。

## 如何定位对话
<!-- weave: architecture id=structure -->

外部扫描发现由 CLI 创建的历史，转录内核解析回合。列表按项目、来源和会话身份展示，正文按需读取。停用扫描来源后保留已导入记录，实际续接还需检查原始路径与引擎能力。
