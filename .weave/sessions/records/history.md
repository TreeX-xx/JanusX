---
id: sessions-records-history
role: decision
state: confirmed
inputs:
  - src/renderer/src/components/SessionPanel.tsx
  - src/renderer/src/components/RecentSessionReader.tsx
  - tests/e2e/session-card-performance.spec.ts
---
# 按需阅读会话历史

列表先显示可用卡片与摘要，扫描增量更新时保留选择和滚动位置。展开预览或打开详情后再请求分段正文。空列表区分扫描中、筛选无结果和确实无记录。关闭上层弹窗时恢复原来的阅读位置。
