---
id: plugins-weave
role: decision
state: confirmed
inputs:
  - plugins/workflowx/manifest.json
  - src/main/plugins/weave-workbench.ts
---
# 脉络插件与上游 MCP 同步

脉络沿用 official.workflowx 和 workflowx_* 工具名。插件封装固定版本的 WorkFlowX MCP，宿主绑定获准的实际工作树。只有蓝图专用连接需要批量索引，日常对话先查标题和摘要，再读取目标章节。

## 更新边界
<!-- weave: architecture id=sync -->

同步上游时核对插件载荷、入口、资源与协议，用真实启动器验证读取、写入预览和权限撤销。安装桌面插件与配置外部 CLI 分开，已有独立会话不会自动切换服务版本。
