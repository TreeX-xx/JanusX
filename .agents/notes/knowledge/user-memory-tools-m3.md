---
{
  "schema": "harness-note/2",
  "id": "939f0bcf-10ec-555f-bd6c-7fdf041c8047",
  "kind": "decision",
  "lifecycle": "implemented",
  "created": "2026-09-15",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/dec987d8-570e-57f0-9694-3e2475a5a532",
  "class": "feature",
  "extensions": {
    "r6Organization": {
      "sourcePath": ".agents/notes/2026-09-15-agent-note-user-memory-tools-over-the-shell-registry--939f0bcf.md",
      "sourceHash": "5985793f4ec2e4784f9f9d7f4f08769fe18a87d3850fd7acabccecefeac7fb49",
      "originalBodyHash": "e2305d1f50f76e16ae312f6ef3a37064bbd99705e76a4852f027b842dd63ba1a",
      "category": "formal",
      "reason": "Retains the source decision in implemented lifecycle; body documents User memory tools over the shell registry. No age-based archival.",
      "edits": [
        "Rebased Markdown destination: ../../proposed/feature/2026-09-14-assistant-chat-landing.md -> ./2026-09-14-assistant-chat-landing--10bb564c.md",
        "Rebased Markdown destination: ../../proposed/feature/2026-09-14-independent-knowledge-assistant.md -> ./2026-09-14-independent-knowledge-assistant--6e34d77d.md",
        "Rebased Markdown destination: ./2026-09-15-user-memory-m1.md -> ./2026-09-15-user-memory-m1--fd02d3bc.md",
        "Rebased Markdown destination: ./2026-09-15-user-recall-m2.md -> ./2026-09-15-user-recall-m2--dec987d8.md",
        "Removed redundant Agent Note title prefix",
        "Removed lifecycle duplicated by frontmatter"
      ],
      "baseline": {
        "revision": "d59d9a8808cf2e3a2f02520144d8371a20ebdf56",
        "path": ".agents/notes/implemented/feature/2026-09-15-user-memory-tools-m3.md",
        "sourceHash": "f407fb17d9e4c42f96b8d35706fb7faf97fb293e424b97f7d27def5e2ff416c7",
        "originalBodyHash": "32a196feee537bf2553cae9611454e602862154edb2f0387a860ca753dd6ea37"
      }
    }
  },
  "updated": "2026-12-12T05:37:21.365Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/c1c04881-a2fb-430f-bc26-528027d0e5cf"
}
---
# 个人记忆的搜索、保存与遗忘工具

## Problem

查看和维护个人记忆需要校验输入、授权和来源，不能把任意项目文件当成用户画像。

## Decision

[插件工具](../../../plugins/personal-profile/src/agent-tools.ts)提供搜索、保存和遗忘操作。[原生服务](../../../plugins/personal-profile/src/service.ts)管理插件生命周期与数据范围。工具按调用检查输入和可用性。

## Alternatives considered

直接写画像文件容易绕过候选状态、用户纠正和遗忘规则。统一走服务接口可以在处理时再次核对状态。

## Consequences

工具随插件可用性提供。保存记忆不会创建项目 Note，遗忘个人记忆也不删除工作树里的工程文件。
