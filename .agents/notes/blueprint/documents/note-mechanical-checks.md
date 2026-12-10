---
{
  "schema": "harness-note/2",
  "id": "3b7d1e9b-8880-5052-93e9-68d26adbceb6",
  "kind": "decision",
  "lifecycle": "implemented",
  "created": "2026-09-19",
  "class": "process",
  "extensions": {
    "r6Organization": {
      "sourcePath": ".agents/notes/2026-09-19-agent-note-note-mechanical-gates-run-in-verify--3b7d1e9b.md",
      "sourceHash": "532d9f2511bcfbbeb930cc509f08fbb2f39539f62693366b61668a7571f63584",
      "originalBodyHash": "27e83b7a52178efc99397f90fa74d4edd4d70a2fe153aab70a3a0cfad81f2c99",
      "category": "formal",
      "reason": "Retains the source decision in implemented lifecycle; body documents Note mechanical gates run in verify. No age-based archival.",
      "edits": ["Removed redundant Agent Note title prefix","Removed lifecycle duplicated by frontmatter"],
      "baseline": {
        "revision": "d59d9a8808cf2e3a2f02520144d8371a20ebdf56",
        "path": ".agents/notes/implemented/process/2026-09-19-note-mechanical-checks.md",
        "sourceHash": "532d9f2511bcfbbeb930cc509f08fbb2f39539f62693366b61668a7571f63584",
        "originalBodyHash": "27e83b7a52178efc99397f90fa74d4edd4d70a2fe153aab70a3a0cfad81f2c99"
      }
    }
  },
  "updated": "2026-12-09T10:56:03Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/bd612cd8-0676-4c46-98ba-81d1dc008505"
}
---
# Note mechanical gates run in verify


## Problem

noteX section 5 runs by hand: path depth, lifecycle and class closed sets, header shape, required and forbidden sections, link resolution, and provenance pins have no machine gate. The first strict draft flagged 150 findings on history, most of them checker bugs (CRLF line endings, Windows paths, host-specific adapter wording), plus 4 genuine off-by-one relative links nobody had noticed. Without a gate, every new note repeats the same drift.

## Decision

`scripts/check-agent-notes.mjs` validates formal Notes through the shared harness parser, detects duplicate identities and checks Markdown source, image and reference destinations. The legacy shape validator remains available for older files. `scripts/verify-note-corpus.mjs` additionally validates module structure, migration identity/creation dates and protected source hashes. Historical move evidence resolves later path changes without rewriting the original migration report; the exact protected-link exception and current corpus results are documented in [responsibility reorganization](../module-responsibilities.md).

Later moves also resolve through [knowledge reorientation evidence](../../../../docs/migrations/note-knowledge-reorientation.json). The subsequent [Blueprint planning reorganization](../../../../docs/migrations/note-blueprint-planning.json) moves the continuing product direction into Blueprint and separates the current roadmap, personal workspace proposal and historical reading entry. All three reports preserve their original source paths; the checker follows the combined chain and rejects cycles, duplicate sources and target case collisions across reports. Corpus counts describe the actual current schema and remaining protected paths, rather than subtracting the historical deferred count. This supports archiving the three formerly protected knowledge drafts while retaining their IDs, creation dates and working-tree content. It does not relax the exact-hash exception for any source that remains protected.

`合并吸收（2026-10-21 起）另立删除映射 [note-consolidation.json](../../../../docs/migrations/note-consolidation.json)：被吸收 Note 的 UUID、created 与源哈希留在清单里，事实与取舍原文并入幸存 Note 正文，`verify-note-corpus` 对映射内目标改为校验吸收记录一致、幸存目标身份正确、被吸收路径不再存在；引用方在合并当批已修复到幸存身份。原始迁移报告保持原字节，吸收身份不再要求活体存在。

`scripts/check-skills-sync.mjs` compares shared Claude and Codex skill files after normalizing host paths. JanusX reads WorkflowX rules through the plugin MCP. When both local skill directories are absent, the check succeeds with zero comparisons. `check:notes` runs in `verify`; `check:skills-sync` is included by `verify:local`. The mechanical gate and relocation tests cover the real repository and invalid fixtures; corpus navigation tests independently check reachability.

## Alternatives considered

- Keep hand checks and fix notes on review: zero code, but the 4 broken links prove reviewers miss depth arithmetic; drift grows with every parallel landing.
- One mega-script covering harness schema too: strongest case is a single gate, but the schema, hashing, and receipt lattice already have harness-core suites; duplicating them here forks the source of truth.
- Fail the build on every historical finding with no allowlist: purest gate, but two version pins predate the rule and describe real release context; they stay allowlisted with a cutover cleanup note instead of rewriting history.
- Do nothing / reuse — keep the checklist prose only: preserves the current workflow, but a rule no machine enforces stops being a rule under parallel agents.

## Consequences

- **Original verification**: `check:notes` passed 106 old-shape notes with 0 errors; `check:skills-sync` passed 47 shared files; 3 notes received link-depth repairs. The five-test gate run and these counts describe the original delivery, not the current corpus.
- **Costs and limits**: cross-checkout links resolving outside the repo root are skipped, not verified; two grandfathered version pins stay allowlisted until the cutover rewrites live constraints. Revisit when the new-shape gate (`verify-harness-standard`, managed-block sync) lands in WorkFlowX.

## Verification

2026-10-09: After the Blueprint planning reorganization, Main ran `npx vitest run tests/unit/note-relocations.test.ts tests/unit/agent-notes-check.test.ts tests/unit/note-corpus-navigation.test.ts --maxWorkers=2 --reporter=dot`; 3 files and 20 tests passed. These cover successive archive/product moves, final target identity, cross-report conflicts and real-corpus navigation. `node scripts/verify-note-corpus.mjs` rebuilt the shared index and verified 276 current documents using the pinned format, with no remaining protected files and 0 errors. Its 24 unbound-repository read diagnostics remain explicit; they do not prove foreign checkout contents. `npm run check:notes` reported 0 errors and 17 existing external-link diagnostics. The three archived reconstruction bodies were compared with pre-edit working-tree snapshots and match apart from the repaired current-entry link; their UUIDs and creation dates remain unchanged. `git diff --check` passed. Runtime functionality and model quality were not exercised by this documentation maintenance.
