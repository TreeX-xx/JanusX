---
{
  "schema": "harness-note/2",
  "id": "1967a4a6-263d-4993-8bb0-80994e05ef9a",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-12-12",
  "updated": "2026-12-14T09:40:55.272Z",
  "moduleState": "implemented",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/922468ab-c0ff-48ba-bade-81041368ef9d",
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"plugins/figma/manifest.json","role":"entry"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/terminal/codex-figma.ts","role":"implementation"}
  ]
}
---

# 外部服务与开发工具

## Responsibility

维护可选开发工具如何接入本机环境和外部服务。每个包单独声明能力、运行依赖和授权范围。

## Design

[Docker](docker-management-entry.md)使用所选容器环境。[CPA](service-integrations.md)区分本地托管进程与外部实例。[Build Apple Apps](build-apple-apps.md)读取工作树内的 Xcode 工程和可用模拟器。[飞书文档](feishu-docs.md)从提交生成可编辑摘要，用户预览后再发布。飞书私聊操作终端另走[远程会话网关](../../remote/remote-control.md)。

[Figma 清单](../../../../plugins/figma/manifest.json)定义插件入口，终端侧桥接见 [Codex 适配](../../../../src/main/terminal/codex-figma.ts)。各工具能否实际运行还取决于本机依赖、登录和当前项目权限。通用安装与能力校验由[插件平台](../module.md)负责。

[Notion](../../../../plugins/notion/manifest.json) 使用官方 [Notion MCP](https://developers.notion.com/guides/mcp/build-mcp-client) 的浏览器授权、PKCE 和本机回调。可信原生服务只向 `mcp.notion.com` 请求授权和工具，按连接串行刷新令牌，通过宿主加密保存注册信息与凭证。登录账号的工作区访问权限对获授权项目共用。移除连接会清除本机凭证，不代替在 Notion 撤销授权。此连接独立于 Codex 的 MCP 配置。

工具箱中可搜索页面、按链接读取、预览并将最多 30,000 字的节选交给会话草稿。Codex 的 `#Notion` 和 `#Mermaid` 在对应插件可用时打开工具，宿主在用户核对后把内容放进草稿。Notion 仅在用户确认后创建选定页面的子页面，支持 Markdown 正文和 Mermaid 代码块。也可用 Notion 打开 [Mermaid 文件](../plugin-platform-design.md#官方插件案例mermaid-图表预览)，选择父页面后读取当前绑定的文件。预览绑定连接、视图和正文，五分钟内只能提交一次。创建结果不明确时提示核对父页面，避免重复创建。

用 `npm run dev:notion` 启动本地测试。真账号授权、工作区权限及图表在 Notion 中的显示仍需在目标工作区验证。
