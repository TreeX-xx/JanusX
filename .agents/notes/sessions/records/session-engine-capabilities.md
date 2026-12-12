---
{
  "schema": "harness-note/2",
  "id": "e29da5b4-dc65-40a9-883d-9026e3b280b1",
  "kind": "decision",
  "lifecycle": "implemented",
  "created": "2026-09-22",
  "class": "feature",
  "relations": [
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/36a4c7d5-fc0f-4436-9fc0-f925ef8fc4f7"}
  ],
  "extensions": {
    "r5Migration": {
      "sourceHash": "dd40b9880d9642ce4cdecb7d627334f58f025c64e38a7adbcbf6a3a76e7713bd",
      "repairs": ["relations[0].reason"],
      "originalRelations": [
        {
          "type": "related-to",
          "target": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/36a4c7d5-fc0f-4436-9fc0-f925ef8fc4f7",
          "reason": "The content slice defines turn prompt and excerpt fields; this slice supplies excerpts for every engine with a readable transcript store"
        }
      ]
    },
    "r6Organization": {
      "sourcePath": ".agents/notes/2026-09-22-agent-note-per-engine-hook-capabilities-plus-transcript-resolvers--e29da5b4.md",
      "sourceHash": "261a763454bb4a6bd3b611d9a6a6d5aa16da099b20e30bc24afbbe344617cf26",
      "originalBodyHash": "471ce0335d6ba5287fb201f0754dc3556a0269176a44032e5d9752de650dac02",
      "category": "formal",
      "reason": "Retains the source decision in implemented lifecycle; body documents Per-engine hook capabilities plus transcript resolvers. No age-based archival.",
      "edits": ["Removed redundant Agent Note title prefix"],
      "baseline": {
        "revision": "d59d9a8808cf2e3a2f02520144d8371a20ebdf56",
        "path": ".agents/notes/implemented/feature/2026-09-22-session-engine-capabilities.md",
        "sourceHash": "261a763454bb4a6bd3b611d9a6a6d5aa16da099b20e30bc24afbbe344617cf26",
        "originalBodyHash": "471ce0335d6ba5287fb201f0754dc3556a0269176a44032e5d9752de650dac02"
      }
    }
  },
  "updated": "2026-12-12T05:42:42.058Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/0cb931e1-e33c-4e38-a9d9-9d652796d935"
}
---

# 各引擎的事件、转录与恢复能力

## Problem

启动一个 CLI、收到回合事件、发现原生历史和恢复线程依赖不同接口。支持其中一项不能推出其他几项可用。

## Decision

[引擎能力表](../../../../src/main/notifications/agent-engine-capabilities.ts)声明事件与存储适配器。[会话接口](../../../../src/shared/ipc/session.ts)决定能否提供原生恢复，[主进程检查](../../../../src/main/sessions/session-recovery.ts)核对实际目录、历史文件和身份。

| 引擎 | 历史来源 | 续接边界 |
| --- | --- | --- |
| Claude Code | 项目 JSONL | 按原生会话 ID 恢复 |
| Codex | rollout 与本机归档 | 按原线程恢复，保留分页历史来源 |
| OpenCode | 对应数据目录的 SQLite | 核对会话是否存在后恢复 |
| Antigravity CLI（Agy） | 原生历史与步骤 | 核对原生身份后恢复 |
| Pi | 按文件发现的原生历史 | 未归档的导入历史可显式恢复，普通续接使用交接 |
| Janus CLI | 已登记的应用会话历史 | 应用内读取与 CLI 启动参数分开处理 |
| DSH | 提交记录与原生用量来源 | 用量扫描不提供原生恢复，续接使用交接 |
| Shell | 终端布局 | 冷启动重新创建 Shell，不恢复 Agent 线程 |

同引擎原生恢复和新会话交接使用不同的检查与输入。发生身份冲突时不提供含糊的恢复目标。各引擎的安装、登录和事件适配见[外部 CLI](../../terminal/cli/module.md)。

## Alternatives considered

从 PTY 屏幕反推完整对话会混入重绘和控制序列。只用最后修改时间寻找历史则会误选同目录中的其他会话。

## Consequences

表中列出宿主支持的路径。外部 CLI 的实际版本、登录、原生历史是否存在和目标环境权限仍需逐次核对。写入 PTY 成功不等于提供方已接收交接。
