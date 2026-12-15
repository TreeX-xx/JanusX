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
  "updated": "2026-12-12T05:32:43.864Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/bd612cd8-0676-4c46-98ba-81d1dc008505"
}
---
# Note 格式、链接与全量校验

## Problem

文档格式正确仍可能存在错误的模块归属、失效的章节锚点或历史身份丢失。普通 Markdown 检查无法验证 Task 的验收引用。

## Decision

运行 `npm run check:notes`，由[单篇检查器](../../../../scripts/check-agent-notes.mjs)校验固定格式、重复身份和相对路径。涉及结构调整时再运行 `node scripts/verify-note-corpus.mjs`，通过[共享索引和迁移链](../../../../scripts/verify-note-corpus.mjs)检查目录、最近父级、任务验收引用、原始创建日期和章节定位。

## Alternatives considered

只检验文件存在会遗漏同路径换身份和错误锚点。只检查历史映射则无法发现新增文档的错误。

## Consequences

仓库外的 Markdown 路径和未绑定仓库的引用单独报告。缺少外仓上下文时，不能以本仓通过推断对方内容有效。

## Verification

[相对链接回归](../../../../tests/unit/agent-notes-check.test.ts)和[迁移链回归](../../../../tests/unit/note-relocations.test.ts)分别维护边界样例。新一批迁移的来源见[归属记录](../module-responsibilities.md)。
