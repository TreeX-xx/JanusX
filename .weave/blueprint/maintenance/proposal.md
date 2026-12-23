---
id: blueprint-maintenance-proposal
role: decision
state: confirmed
inputs:
  - src/main/harness/chat-context.ts
  - tests/unit/blueprint-maintenance-commit.test.ts
---
# 旧蓝图的讨论范围与写入提案

画布选择只改变下一次讨论读取的范围。提案固定原始文件、内容摘要和目标工作树，展示逐文件差异。来源变化先保留草稿并重新比较，提交成功后刷新视图。审核修复另行校验报告版本。
