---
{
  "schema": "harness-note/2",
  "id": "5352fb79-fb38-570a-aed8-7f39cac2a91b",
  "kind": "decision",
  "lifecycle": "archived",
  "created": "2026-09-18",
  "class": "architecture",
  "extensions": {
    "r6Organization": {
      "sourcePath": ".agents/notes/2026-09-18-agent-note-external-runner-backflow-through-handoff-and-takeover--5352fb79.md",
      "sourceHash": "cc1a6874db8bee060a05f4b505b34433180957c39c541520864803e515cf01bb",
      "originalBodyHash": "ec97765cfa5c9cb9897e654f306962692726e24755ec0981a83b98f6dda4010f",
      "category": "formal",
      "reason": "Retains the source decision in implemented lifecycle; body documents External runner backflow through handoff and takeover. No age-based archival.",
      "edits": ["Removed redundant Agent Note title prefix","Removed lifecycle duplicated by frontmatter"],
      "baseline": {
        "revision": "d59d9a8808cf2e3a2f02520144d8371a20ebdf56",
        "path": ".agents/notes/implemented/architecture/2026-09-18-external-runner-backflow.md",
        "sourceHash": "cc1a6874db8bee060a05f4b505b34433180957c39c541520864803e515cf01bb",
        "originalBodyHash": "ec97765cfa5c9cb9897e654f306962692726e24755ec0981a83b98f6dda4010f"
      }
    }
  },
  "updated": "2026-12-12T05:34:14.308Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/52c58019-061e-429e-9140-3af2428ce5d4",
  "disposition": {"reason":"旧桌面执行、蓝图原型和第一版接入方案已由工作树内的官方插件与 harness-note/2 接替。保留历史设计理由和既有验收条款。"}
}
---
# 旧桌面执行器的外部交接

## Problem

本地执行与外部 CLI 曾共享同一 Task。只凭界面状态切换执行者，可能在两个位置同时启动工作。

## Decision

早期方案通过显式交接、运行身份和接管确认转移执行权。当前桌面仅保留[运行记录与结果入口](module.md)，不能从旧交接按钮推断仍可启动桌面执行器。

## Alternatives considered

直接复用本机运行记录不能证明外部进程已停止。先完成交接增加一次确认，但能保留原始证据。

## Consequences

历史运行的本地线程与可携带回执分别解释，缺少本地记录时不自动认领执行。
