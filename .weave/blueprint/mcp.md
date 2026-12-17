---
id: blueprint-mcp
state: confirmed
inputs:
  - src/main/plugins/weave-workbench.ts
  - plugins/blueprint/src/ui/weave/api.ts
---
# 蓝图与脉络的 MCP 接口

官方插件标识沿用 official.workflowx。宿主为聊天与蓝图建立各自的连接，限定实际工作树与读写权限。蓝图读取 weave://blueprint/index 获取元数据，打开文档时再读对应来源。

## 修改原文
<!-- weave: architecture id=write -->

提交前核对工作树、页面、原文摘要和预览身份。切换或关闭页面使待提交操作失效。结果不确定时先重读原文，不能自动重复写入。跨文件原子事务仍待实现。

## 日常维护

Agent 按目标检索，交付前用 workflowx_note_list 的 file 参数按改动路径匹配直接输入和共用约束。读取受影响的条件，执行检查后逐项记录，未验证的部分保留原状并说明。进展有变化就读取 id#work/progress，用需求 id 和 progress 单独预览、提交、读回。仅证据授权不能改进度。只读、未授权或只讨论时不写。服务不监听工作区，也不自动执行资料里的命令。
