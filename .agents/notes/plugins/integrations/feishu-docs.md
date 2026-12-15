---
{
  "schema": "harness-note/2",
  "id": "a3f6cb08-32ee-48b2-972c-8e180c8fbd28",
  "kind": "note",
  "lifecycle": "accepted",
  "created": "2026-12-03",
  "updated": "2026-12-12T05:24:58.735Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/1967a4a6-263d-4993-8bb0-80994e05ef9a",
  "tags": ["plugins","feishu","documents"]
}
---

# 飞书文档

在工具箱打开「飞书文档」，初稿取自当前工作树最近七天的最多 25 条 Git 提交标题。用户可改写标题和正文，也可在无提交记录的项目中直接填写。粘贴飞书云盘文件夹链接后，预览页展示目标和将要写入的全文。点击「确认发布到飞书」才会创建文档。发布成功后可打开文档或开始下一份摘要。[项目页面](../../../../plugins/feishu-docs/src/view.tsx)

插件使用独立的飞书自建应用凭据。管理员为应用开通 `docx:document` 后发布应用版本，并把目标文件夹的编辑权限授予应用。用户在插件设置中验证 App ID 和 App Secret。系统加密存储保护持久化凭据，页面只读回已连接的 App ID。飞书会话控制使用自己的插件、授权和配置。[凭据与发布服务](../../../../plugins/feishu-docs/src/service.ts) · [飞书会话插件](../../remote/requirements/feishu-session-control.md)

每个工作树保存一份当前预览和发布结果。创建返回文档 ID 后先在本地记录，再写入正文。续写使用相同文档、原始修订号和请求标识。若创建请求已发出但结果不明，页面引导用户检查目标文件夹。关闭或重开页面后仍可查看这次发布。[文档 API 调用](../../../../plugins/feishu-docs/src/publication.ts) · [恢复和重复发布测试](../../../../tests/unit/feishu-docs.test.ts)

隔离的 JanusX 桌面端已从测试签名包安装插件，在项目工具箱生成并预览 Git 摘要，也已验证尚未连接飞书时的发布提示。自动化测试覆盖工作树隔离、目标校验、创建响应丢失和重启后的续写。真实租户的文件夹授权、文档创建和协作者可见性待联调。需求文档发起 Agent 会话、圆桌纪要导出留待后续。[桌面验收脚本](../../../../scripts/plugins/check-feishu-docs-apple-desktop.mjs) · [候选记录](../ideas/plugin-platform-and-feature-modularization.md)
