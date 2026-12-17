---
id: agent-superagent-playbook
role: decision
state: confirmed
inputs:
  - src/main/janus/superagent/project-workflow-library.ts
  - src/main/janus/superagent/project-workflow-tools.ts
  - tests/unit/superagent-workflows.test.ts
---
# 复用项目流程

从计划或现有执行提取步骤职责、依赖与验收条件。保存前核对 2 至 8 个节点、角色、引擎和返修上限。流程定义与每次运行结果分开，复用时重新解析项目和权限。
