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

用户可以先制定并命名一套常驻流程，无需先执行一次。以后在同一项目中开新对话或重启应用，点选流程或说出名称并给出本次目标即可调用，无需重述分工。常驻指流程定义持续可用。保存本身不派工，每次调用各自保留运行记录，中断后仍须明确继续。

用户可以新增、查看、修改、调用和删除本项目的常驻流程。可以直接用自然语言制定规则，也可以从计划或现有执行提取步骤职责、依赖与验收条件。保存前核对 2 至 8 个 Worker 节点、角色、引擎和返修上限。流程定义与每次运行结果分开，复用时重新解析项目和权限。

本次补充只影响这次运行。用户明确要求修改常驻规则时才生成新版本，已启动的运行保留原版本。常驻规则可引用本项目获准的 Weave 需求及验收条件。具体管理操作、工具调用和新编排界面的需求见[常驻流程的制定与调用](orchestration.md)。
