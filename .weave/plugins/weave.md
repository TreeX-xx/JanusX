---
id: plugins-weave
role: decision
state: confirmed
inputs:
  - plugins/weave/manifest.json
  - src/main/plugins/weave-workbench.ts
---
# 脉络插件与上游 MCP 同步

脉络插件使用 official.weave，服务名和启动命令均为 weave。weave_read 提供协作规则，weave_list、weave_get、weave_context 用于查询，weave_init 和 weave_write 分别初始化和维护内容。插件封装固定版本的 Weave MCP，宿主绑定获准的实际工作树。只有蓝图专用连接需要批量索引，日常对话先查标题和摘要，再读取目标章节。

## 更新边界
<!-- weave: architecture id=sync -->

同步上游时核对插件载荷、入口、资源与协议，用真实启动器验证读取、写入预览和权限撤销。安装桌面插件与配置外部 CLI 分开，已有独立会话不会自动切换服务版本。

## 身份迁移

旧插件 official.workflowx 与新插件的原生入口不同。新包须经过签名验证并确认权限。只有旧登记回执与客户端配置完全一致，且新名称没有冲突时，才迁移 Codex 或 Claude Code 的启动项。保留用户自管配置，旧会话退出前保留它使用的包。独立客户端需同步迁移 WEAVE_WORKSPACE_ROOT、WEAVE_NOTE_ACCESS 和 WEAVE_NOTE_ROLE。
