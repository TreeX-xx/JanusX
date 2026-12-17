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
