---
id: workspace-storage
role: decision
state: confirmed
inputs:
  - tests/e2e/desktop-workspace-storage.spec.ts
---
# 私有状态存到用户数据目录

主进程在有效 userData 下按 `janusx/workspace-state/<storageId>/` 管理版本清单、launch.json 和日志。工作区身份与显示名分开。新项目直接使用私有存储，历史检查点路径只用于清理，工程知识仍跟随版本库。
