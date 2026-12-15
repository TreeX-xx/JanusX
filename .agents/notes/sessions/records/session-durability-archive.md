---
{
  "schema": "harness-note/2",
  "id": "b74e8ae5-c2c9-4e08-8306-fe1d94e6ebf0",
  "kind": "decision",
  "lifecycle": "implemented",
  "created": "2026-09-21",
  "class": "feature",
  "relations": [
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/c23ebb35-2d89-4c56-8dee-03bb7e277a22"}
  ],
  "extensions": {
    "r5Migration": {
      "sourceHash": "6c0ea2ed5104dd66abc0bff2fa6108cc8506eedac303b1575f10204001935e86",
      "repairs": ["relations[0].reason"],
      "originalRelations": [
        {
          "type": "related-to",
          "target": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/c23ebb35-2d89-4c56-8dee-03bb7e277a22",
          "reason": "Shutdown durability and archived sessions for the session requirement"
        }
      ]
    },
    "r6Organization": {
      "sourcePath": ".agents/notes/2026-09-21-agent-note-session-durability-with-quit-flush-and-archived-scope--b74e8ae5.md",
      "sourceHash": "0c2a9a3cc96da1898bbefeac1a10dd2184d5188216fa793fc48324c1ebfffe07",
      "originalBodyHash": "713f083d82d07c4fd5ecfb774b51acf402a821306d0887b90a6e2667191b7bb7",
      "category": "formal",
      "reason": "Retains the source decision in implemented lifecycle; body documents Session durability with quit flush and archived scope. No age-based archival.",
      "edits": ["Removed redundant Agent Note title prefix"],
      "baseline": {
        "revision": "d59d9a8808cf2e3a2f02520144d8371a20ebdf56",
        "path": ".agents/notes/implemented/feature/2026-09-21-session-durability-archive.md",
        "sourceHash": "0c2a9a3cc96da1898bbefeac1a10dd2184d5188216fa793fc48324c1ebfffe07",
        "originalBodyHash": "713f083d82d07c4fd5ecfb774b51acf402a821306d0887b90a6e2667191b7bb7"
      }
    }
  },
  "updated": "2026-12-12T05:42:42.058Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/0cb931e1-e33c-4e38-a9d9-9d652796d935"
}
---

# 会话持久化、退出刷盘与归档范围

## Problem

应用启动时可能在已有记录尚未读完前收到终端事件。若直接保存新会话，旧记录可能被覆盖。

## Decision

[会话注册表](../../../../src/main/sessions/session-registry.ts)先加载再修改。区分首次运行时文件缺失与已有文件读取失败，后者应避免把空状态写回。退出时刷新待写记录。归档只改变会话在列表中的范围，不删除提供方原生历史。

## Alternatives considered

每次变更都完整重读会增加开销。把读取失败当成空集合虽然简单，却会掩盖损坏并丢失历史。

## Consequences

归档后的恢复仍受[引擎能力和身份校验](session-engine-capabilities.md)限制。正常退出刷盘不能保证强制终止前的最后一次写入已完成。
