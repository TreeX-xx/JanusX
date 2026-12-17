---
id: workspace
role: module
state: confirmed
inputs:
  - src/main/workspace/runtime.ts
  - src/main/workspace/backend-entry.ts
---
# 工作区、运行环境与项目

管理项目、运行环境和工作树，给终端、文件、Git、会话和工程知识提供一致的操作范围。

## 确定操作目录
<!-- weave: architecture id=structure -->

先按项目解析 Local、WSL 或 SSH 目标，再选择实际工作树。文件、Git 和启动配置使用该目录。已运行的进程保持原目标，续接时复核会话身份和可用性。
