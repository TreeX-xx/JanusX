---
{
  "schema": "harness-note/2",
  "id": "28ce4fe4-bca4-5cbb-b7d7-e068e14ab387",
  "kind": "decision",
  "lifecycle": "implemented",
  "created": "2026-09-18",
  "class": "architecture",
  "extensions": {
    "r6Organization": {
      "sourcePath": ".agents/notes/2026-09-18-agent-note-harness-s9-readiness-on-janusx-with-the-f-matrix--28ce4fe4.md",
      "sourceHash": "fab9f409127852f35e4aa6220224cd7053e90c63b1a913a505855835351ff931",
      "originalBodyHash": "be118dc0ab92d7cf705bef00538e0a836ea5ec9b49913e9d457466bf914a6b11",
      "category": "formal",
      "reason": "Retains the source decision in implemented lifecycle; body documents Harness S9 readiness on JanusX with the F-matrix. No age-based archival.",
      "edits": [
        "Rebased Markdown destination: ../note://62b44166-82f0-41ff-838d-e2b02388ed06/c514cc8a-ba91-4102-add4-54f7f8460ee9 -> ../../../janus-agentX/.agents/notes/implemented/architecture/2026-09-18-harness-task-execution.md",
        "Rebased Markdown destination: 2026-09-19-desktop-delegated-modes.md -> ./2026-09-19-desktop-delegated-modes--fbac0251.md",
        "Rebased Markdown destination: 2026-09-19-desktop-task-implementation.md -> ./2026-09-19-desktop-task-implementation--958007ff.md",
        "Rebased Markdown destination: 2026-09-19-share-import.md -> ./2026-09-19-share-import--eece2e89.md",
        "Rebased Markdown destination: 2026-09-18-legacy-loop-removal.md -> ./2026-09-18-legacy-loop-removal--b766003d.md",
        "Rebased Markdown destination: 2026-09-18-task-contract-adoption.md -> ./2026-09-18-task-contract-adoption--6b7c688e.md",
        "Rebased Markdown destination: 2026-09-18-project-conversation-controller.md -> ./2026-09-18-project-conversation-controller--4ffa1606.md",
        "Rebased Markdown destination: 2026-09-18-harness-portable-results.md -> ./2026-09-18-harness-portable-results--11d8826d.md",
        "Rebased Markdown destination: 2026-09-18-own-notes-namespace.md -> ./2026-09-18-own-notes-namespace--5559a0b8.md",
        "Rebased Markdown destination: 2026-09-19-desktop-implementation-history.md -> ./2026-09-19-desktop-implementation-history--854981c7.md",
        "Removed redundant Agent Note title prefix",
        "Removed lifecycle duplicated by frontmatter"
      ],
      "baseline": {
        "revision": "d59d9a8808cf2e3a2f02520144d8371a20ebdf56",
        "path": ".agents/notes/implemented/architecture/2026-09-18-harness-s9-readiness.md",
        "sourceHash": "b717888508d40d62a191ec518858c1a6f8f967c48849c3687e3ccb66d0c02123",
        "originalBodyHash": "e749fe9457fa84dbfd031ec82749f7dbfbc967bc4391a752e40606dbaf700b53"
      }
    }
  },
  "updated": "2026-12-12T05:41:40.325Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/52c58019-061e-429e-9140-3af2428ce5d4"
}
---
# Harness 跨宿主兼容性验证矩阵


## Problem

Schema, storage, graph editing, roundtable artifacts, shared turns, and run-state adapters have implementations across the three repositories. The plain CLI and Ink execute scoped internal tasks with declared checks and mode-specific review receipts. New Note blueprints share the main Chat controller, and action drafts can be explicitly adopted as task contracts. The desktop internal host implements scoped file changes before verification; xdel completes one delegation and xflow adds independent review with bounded repair. Real-provider Electron acceptance remains open. A repository-specific F01–F12 ledger identifies both verified mechanisms and missing integration so that partial segment implementations cannot be mistaken for a completed cutover.

## Decision

`tests/unit/harness-s9-acceptance.test.ts` pins the JanusX slice with six checks: F03 concurrent same-hash replaces land exactly once and the loser retries cleanly against the fresh hash; F09 double start never duplicates execution and verify parks the run; F07 closeout without a receipt refuses `NOT_READY` instead of passing vacuous; F10 rescans rebuild the identical projection with no persistent index and pick up external edits watcher-free; F11 degraded renderer APIs reject instead of faking success; F12 share exports exclude `.local` and twin checkouts of one repo demand explicit binding.

Recorded F-matrix (J = JanusX test, A = janus-agentX suite, E = existing suite, G = gap):

- F01 schema rejects: A (core parse fixtures); J indirect through bundle/producer validation.
- F02 hash stability: A (`hash.test.ts`); J indirect through live-snapshot equality.
- F03 single-winner transactions: J direct (new).
- F04 journal crash recovery: A (injected crash stages); same library JanusX rides on.
- F05 bundle retry and coverage: J direct (artifact-bundle suite plus the retry guard).
- F06 receipt validity: A (evaluateReceipt, canonical review digest, scoped execution and verification); J live-snapshot and adapter coverage with the same shared validator.
- F07 closeout lattice: A (commit/dirty/no-git branches); J gate-level (receipt-less refusal, unsatisfied passthrough).
- F08 dual entry and power scope: J/E (shared project controller, turn exclusion, proposal ownership, validated Note context and browser dual-entry interaction with mocked host ports). The [durable-history boundary](./desktop-task-implementation.md) includes built Electron acceptance with deterministic HTTP model responses, real scoped file tools, checks, receipts, closeout and application restart. External real-model Electron acceptance remains G.
- F09 external runners and idempotence: J direct (double start, verifying park, handoff file, idempotent create retry).
- F10 cross-host equivalence and index rebuild: J partial (rescan stability, shared `validateNote` across producers, roundtable draft adoption through real verification and fresh-clone result/coverage reconstruction); shared foreign-asset/profile checks and desktop implementation/repair tool tests pass; complete chat/CLI/built-in interaction equivalence remains G.
- F11 degraded-mode honesty: J direct (fallback rejects; the panel carries no install prompt by construction).
- F12 portable shares and checkout binding: J direct (whitelist export, twin-checkout refusal).

## Alternatives considered

- Claim S9 done now — strongest case is momentum, but the skills switch, old-asset policy, version matrix, and pushes are all outstanding; declaring done would be exactly the unverified cutover this ledger exists to prevent.
- Run the whole F01–F12 battery inside JanusX — strongest case is one-repo proof, but core hashing, journal crashes, and receipt lattices live in janus-agentX packages; duplicating their fixtures here forks the source of truth.
- Convert historical working Notes into managed assets: this yields one schema, but rewrites their meaning and links. The shared scanner retains them as foreign prose, with unknown claimed Harness versions reported as errors.
- Do nothing / reuse — keep segments landed-but-unledgered; rejected because the next stop (Step 4/5 and any release) would build on unmapped gates.

## Consequences

- **Gains**: six S9 checks pass; every F clause has an owner and a path. Typecheck passes; neighboring suites stay green (re-verified at commit time). Cross-repo verification 2026-09-19: WorkFlowX standard fixtures and managed-pair sync pass (adopter checkouts included through a scratch list); janus-agentX harness-core 71, harness-node 34, and notes-cli 8 tests pass; adopter skill copies are gitignored local deployments, so the entry switch lands as a redeploy batch rather than a tracked-file deletion.
- **Costs and limits**: old working notes scan as foreign-namespace with zero invalid diagnostics since [own-notes-namespace](../../blueprint/documents/history/own-notes-namespace.md); the retain-or-delete decision settled on retain with no bulk rewrite, and only live constraints get hand-rewritten as harness decisions at cutover. `.agents/proposal-pool/` with its single ToB entry stays frozen under the same retain rule: no reader references it, and new proposals enter as idea drafts instead. The entry switch landed 2026-09-19: adopter skill and entry working copies now run the WorkFlowX managed rules (whole-file sync plus adapted entries, dual-surface sync PASS), and the stale local skill templates are gone. Commands, teammate agents, plugin metadata, and the environment-init module were de-hybridized in the same pass; zero `Hybrid` references remain in either surface. Distribution stays on sibling checkouts with no registry (decided 2026-09-19): versions are the recorded checkout SHAs in the release matrix, and the registry path reopens only on multi-machine or CI consumption. Re-pinned this checkout to the sealed standard digest after the final signature the same day. WorkFlowX uses task-note rules locally; JanusX and janus-agentX retain the older rules, and the sync list includes only WorkFlowX. Adaptation flows one way only: WorkFlowX changes define the standard and JanusX with janus-agentX adapt to them; no push lands while the three-repo versions diverge. [Portable task results](./harness-execution-adapter-s8.md) support formal evidence, fresh-checkout reconstruction and shared current-branch closeout. [Shared project conversations](../../sessions/threads/project-conversation-controller.md) and [explicit task adoption](./task-contract-adoption.md) close the new Note entry workflow. The [legacy maintenance loop](../../blueprint/maintenance/legacy-loop-removal.md) has exited in JanusX with settlement kept; per-checkout share import ([share import](../../blueprint/workspaces/share-import.md)) covers the JanusX half of partial apply, with cross-machine orchestration still explicit. The [desktop implementation host](./desktop-task-implementation.md) runs scoped model tools before verification and implements reopened attempts within the shared repair budget. The [delegated desktop host](./desktop-delegated-modes.md) and its CLI peer execute xdel/xflow with distinct role identities, read-only independent evaluation, tested-manifest receipts and bounded repair. Built Electron fixtures cover all three modes with deterministic HTTP models. A real-model probe on 2026-09-19 reached a live OpenAI-compatible endpoint and confirmed the honesty path end to end: the model read the target but emitted non-protocol edit syntax, verification failed, review returned needs-fix, the bounded repair ran, and the run parked without ever claiming done. A retry the same day proved the model itself is protocol-capable (forced tool calls return standard payloads in seconds), but the agentic multi-step loop fails at the gateway, which rejects chained item references. External real-model acceptance therefore stays open on gateway and stack interop, not on harness plumbing: either run the same suite against a gateway with full multi-step support, or sanitize the multi-step payload to pure chat completions. A second gateway the same day confirmed the pattern from the other side: its model emits native tool calls unforced, yet the first chained tool-output submission fails because the gateway demands reference ids the loop does not supply. Single-shot calls pass on both gateways; multi-step tool loops fail at the translation layer on both. Ink binds commands and ordinary messages to the same task controller. The shared profile gate refuses unsupported managed writes and execution while retaining browsable Notes. Ink native screens, real-model desktop acceptance, cross-machine launch orchestration, multi-task dependency scheduling, and versioned cross-repo releases remain integration work. The [shared execution host](note://62b44166-82f0-41ff-838d-e2b02388ed06/c514cc8a-ba91-4102-add4-54f7f8460ee9) records the executable CLI boundary. The release matrix, cross-checkout partial apply, and full cross-host fixture equivalence still need joint verification. The three unified-design documents remain `proposed` until that cutover passes. Publishing follows user authorization.
