---
id: sessions-records-content
role: requirement
state: draft
progress:
  stage: active
  summary: 已按请求组织会话记录并保留原始内容，详情页的完整问答与工具活动分离仍待收尾。
sources:
  - path: .weave/blueprint/documents/assets/requirements-373a503e.md
    at: 显示真实的用户输入和最终回答 · 旧版勾选 8/10
    sha256: 67e07e25c4014c1eb30cfe7b739adf663c84a4059da9641ad902bb9187339e34
inputs:
  - src/main/sessions/history-source-service.ts
  - src/renderer/src/components/RecentSessionReader.tsx
  - src/renderer/src/lib/session-turn-merge.ts
  - tests/unit/session-turn-merge.test.ts
checks:
  ac-1:
    expect: claude/codex/pi/opencode/janus 各引擎解析排除 codex `event_msg` 镜像、`isMeta`、sidechain 与 compact 摘要，fixture 下回合计数与问答配对与 knowledge-transcript 口径一致。
  ac-2:
    expect: 一条用户提问计为一回合，同一提问下的连续 assistant 记录归并为一条回复。各引擎 turnCount 口径一致。
  ac-3:
    expect: firstPrompt 为过滤包装与环境注入后的首个真实用户提问：覆盖 `<command-name>`、`[Request interrupted by user]`、system-reminder、摘要包装，以及 codex 的 AGENTS.md 指令与 `<ENVIRONMENT_CONTEXT>` 注入（以 `metadata.user_input_order` 判别真实输入）。codex 卡片标题不再固定为 AGENTS.md 内容。
  ac-4:
    expect: L3 详情窗显示全量问答正文：用户输入全文与 Agent 文本回复全文。工具调用与 thinking 块不渲染。
  ac-5:
    expect: 超过 512KB 的转录按窗口读取，缺口两侧不虚构问答配对，坏行跳过。摘要即时渲染、全文逐回合懒加载。
  ac-6:
    expect: hook 会话行与外部扫描行按 engine+providerSessionId 合并，同一对话只出现一张卡。晚到的 provider id 合并既有行而非新增。
  ac-7:
    expect: hook 载荷透传 `thread_id` 与 `transcript_path`，codex 回合可解析正文与摘要，不再退化为 status-only。
  ac-8:
    expect: workspace scope 使用归一化路径的前缀或相等判定，相邻工作区会话不再互串。
  ac-9:
    expect: Stop 与 SessionEnd 重复终结不产生幻影回合。历史 turnCount 在重扫时重算而非只增。
  ac-10:
    expect: "`npm run typecheck`、`typecheck:strict-unused`、触达文件 eslint、`npm run i18n:check` 与新增解析 fixture 测试全部通过。"
---
# 显示真实的用户输入和最终回答

扫描、详情和摘要共享转录解析规则。按一个用户请求组织一回合，区分原生内容、工具活动和状态提示。身份冲突时先保留来源证据。
