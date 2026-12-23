---
id: knowledge-recall
role: decision
state: confirmed
inputs:
  - src/main/knowledge/user-overview-service.ts
  - plugins/personal-profile/src/agent-tools.ts
---
# 个人记忆的查询和遗忘

按来源、可用范围和相关程度筛选候选，受当前会话预算限制。工具支持搜索、保存和遗忘，概览与来源卡片应能解释召回依据。关闭召回后不向新请求注入个人材料。
