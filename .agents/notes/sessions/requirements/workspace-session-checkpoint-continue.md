---
{
  "schema": "harness-note/2",
  "id": "c23ebb35-2d89-4c56-8dee-03bb7e277a22",
  "kind": "requirement",
  "lifecycle": "archived",
  "created": "2026-09-21",
  "class": "feature",
  "extensions": {
    "r6Organization": {
      "sourcePath": ".agents/notes/2026-09-21-agent-note-workspace-scoped-sessions-with-rebuilt-checkpoints-and-contin--c23ebb35.md",
      "sourceHash": "6936aed4fafaf2a4f316eb42844314e4a727551de5b868a24ab6ed3358d6d1bf",
      "originalBodyHash": "d8f8a8e30a0ad3c3f0ba9cb6ab090406bac4fd00f2dacb3005020904fce19d78",
      "category": "formal",
      "reason": "Retains the source requirement in draft lifecycle; body documents Workspace-scoped sessions with rebuilt checkpoints and continue-in-new-session. No age-based archival.",
      "edits": ["Removed redundant Agent Note title prefix"],
      "baseline": {
        "revision": "d59d9a8808cf2e3a2f02520144d8371a20ebdf56",
        "path": ".agents/notes/proposed/feature/2026-09-21-workspace-session-checkpoint-continue.md",
        "sourceHash": "6936aed4fafaf2a4f316eb42844314e4a727551de5b868a24ab6ed3358d6d1bf",
        "originalBodyHash": "d8f8a8e30a0ad3c3f0ba9cb6ab090406bac4fd00f2dacb3005020904fce19d78"
      }
    }
  },
  "updated": "2026-12-12T05:36:05.481Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/dc1aca7c-408f-406d-add4-ba78d556b662",
  "disposition": {"reason":"已取消的检查点与早期综合清单不再作为现行需求。仍有效的行为由各职责模块维护，原 AC 保留供追溯。"}
}
---

# 历史需求 · 会话身份、续接与旧快照

## Expected behavior

原需求将会话与终端实例分离，同时设想按会话保存文件快照。稳定身份与历史续接仍由[会话记录](../records/module.md)维护，[持久化文件检查点](../checkpoints/module.md)已退出。

## Proposal

[工作树](../../workspace/worktrees/module.md)提供有效目录，[转录恢复](../records/session-resume-detail.md)按提供方和历史身份选择恢复或交接。原有快照条款不再作为现行需求。

## Alternatives considered

只按工作目录查找原生线程，会在并行会话中把内容和恢复目标混在一起。

## Acceptance criteria

- [ ] AC-1: One workspace lists its agent sessions as cards with engine, cwd, branch, first prompt, message count, and turn state.
- [ ] AC-2: Each card embeds its session's checkpoints with per-file change counts, lazy diffs, and explicit-confirm restore that never prunes other sessions.
- [ ] AC-3: Oversized and binary files report size and kind without content diffing, and blob storage enforces a cap with eviction.
- [x] AC-4: Continue opens a new terminal in the original cwd and leaves the source ledger intact. Same-engine Claude/Codex/Opencode with provider identity restore native history without prompt injection; missing identity or engine switches use an explained handoff. One successful Continue creates exactly one live card, and a failed recovery/create leaves none.
- [ ] AC-5: Checkpoint writes are atomic with rolling backups, and hydration failure blocks writes and surfaces instead of overwriting state.
- [ ] AC-6: Session, turn, and checkpoint records carry reserved worktree identity without requiring worktrees.
- [ ] AC-7: Worktree creation, explicit Ship merge timing, delete-with-preserved-branches, and quit-flush plus cold-restore shells follow the Proposal semantics.
- [ ] AC-8: Closing the software deletes no files, merges nothing, and auto-runs no agents.
- [ ] AC-9: Sidebar rows are worktrees grouped under projects with branch as a card attribute; branches without a worktree never occupy rows.
- [ ] AC-10: Switching the sidebar row re-scopes session cards, checkpoints, diffs, and the turn island to the new worktree, and returning restores cached right-side state.
- [ ] AC-11: Shipped worktrees end through Archive or Delete with sessions centrally archived read-only, checkpoints following the disk, restore refusing without its path, and dirty delete gated on explicit confirmation.
- [ ] AC-12: GitHub repositories show the cached owner avatar on project rows with letter fallback and no login; team login and hosted credentials stay separate.

AC-4 保留编号并按用户确认的三引擎优先范围修订，原“一律交接”属于此前行为。桌面演练 `tests/e2e/desktop-session-continue.spec.ts` 使用构建产物、真实 IPC/PTY 和模拟 Claude/Codex/Opencode/Pi，覆盖原生恢复与无身份交接、单次创建一张卡、源记录保留及失败无活动卡片。运行结果与真实提供方验证边界归恢复 Note；其余 AC 本轮不动。

## Risks

来源不可读或身份冲突时不能猜测原生线程。原验收编号仅供追溯。
