---
progress:
  stage: done
  summary: "已接入 Janus 项目对话和新建的本机 Codex、Claude 会话。已验证真实 Weave 检索、MCP 调用和权限边界。全新模型的理解质量仍需实测。"
id: blueprint-agi-interfaces
role: requirement
state: confirmed
inputs:
  - src/main/plugins/weave-query.ts
  - plugins/blueprint/src/main/brief.ts
  - plugins/blueprint/src/main/service.ts
  - plugins/blueprint/manifest.json
  - src/main/ipc/register.ts
  - src/main/ipc/terminal-handlers.ts
  - src/main/plugins/session-mcp-http.ts
  - src/main/plugins/codex-session-mcp.ts
  - src/main/notifications/agent-hook-bridge.ts
  - tests/unit/blueprint-scenarios.test.ts
  - tests/unit/darwin-managed-codex.test.ts
  - tests/e2e/blueprint-plugin.spec.ts
  - src/main/plugins/weave-workbench.ts
  - src/main/plugins/workflow-chat.ts
  - src/main/plugins/service.ts
  - src/main/llm/chat-orchestrator.ts
  - src/main/llm/on-demand-tools.ts
checks:
  retrieval:
    proof:
      basis: 9a124039a79a070b70f984dc26f8dfbefe871aaad58b3a5f0cbc362cb4e8d2ea
      method: "运行 blueprint-scenarios、weave-blueprint 和 superagent-project-knowledge。用问题和引用查询临时项目，核对原文、版本、约束、关联输入、草稿、待验收项及回写后的单项状态。"
      result: pass
    expect: 不提供历史对话，仅用问题和可选主题、章节或验收引用，能定位相关原文、版本、约束、实现入口和逐项验收状态。区分已确认、草稿和缺口。
  access:
    proof:
      basis: 03fbc520447c0feb2d1458c7c11ec3e77046ee08293d281e444668309e9c30f5
      method: "运行 blueprint-scenarios、weave-blueprint、weave-plugin、plugin-runtime、chat-turn-guard 和 superagent-project-knowledge。核对只读简报、路径、项目授权、来源变化、取消和撤权后的结果隔离。"
      result: pass
    expect: 查询只读且限于获准的当前项目工作树。越权、取消或来源变化时不交付混合结果，不读取个人视图或派发工作。
---
# 蓝图 Plus 的 AGI 接口 · blueprint_brief

2026-12-19 讨论更新。当前只考虑一个新增接口 `blueprint_brief`，让没有聊天历史的 AI 根据眼前的问题读懂项目背景。

## 一次只读查询

- 输入用户的问题，可选带上蓝图当前选中对象的稳定引用。宿主限定已授权的工作树，选中对象只帮助定位。
- 先用 `weave_list` 检索主题，从同一版本的蓝图索引读取归属、验收条件和状态。只补查未命中的决策、需求和想法。复用次要来源的摘录，按需逐条用 `weave_get` 读取原文。首屏只有文件头时由蓝图连接读取对应来源。返回前复核索引版本，未覆盖的内容标明缺口。
- 返回目标、已有取舍及理由、约束、相关实现入口和当前验收状态。分开已确认内容、想法草稿与待核实项，保留可回查的引用、版本和未覆盖范围。
- 先用程序检索与组织，不要求蓝图内置常驻模型。查询不写工程知识，不保存个人视图，也不派发工作。

## 在项目对话读取

为当前项目启用官方脉络和蓝图插件。Janus 项目对话直接提供只读工具。由 JanusX 新建的本机 Codex 和 Claude 项目会话通过本地 MCP 接入，旧会话需新开。传入 `question` 和可选的 `ref`，例如 `blueprint#section/navigation`。工作树由宿主确定。

一次最多返回九个来源，每个来源最多列出五项验收和六个实现入口。先看 `confirmed` 的约束和 `decisions` 的决定，再核对 `review`、`gaps` 和 `omitted`。对未覆盖的内容按引用回读。遇到版本变化需重新检索。

用[新会话试验](fresh-session.md)比较直接检索和有项目背景提示的表现，重点看换一种问法后能否找到同一决定、能否区分旧证据与当前状态。

## 暂缓的设想

此前讨论过按基线分析变化的 `blueprint_changes` 以及主动关注，两者均留待以后。若实际使用中反复漏掉重要变化，再评估按需查询和由[自动化](../plugins/automations/module.md)定期检查的价值。

[推演](scenarios.md)按需使用项目简报。现有项目对话已提供读取、预览和保存[专属视图](knowledge-to-delivery.md)的工具，调用权限与项目背景查询分开。
