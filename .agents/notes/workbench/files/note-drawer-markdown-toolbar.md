---
{
  "schema": "harness-note/2",
  "id": "b327657e-4cf1-561a-98fd-d365d7edc259",
  "kind": "decision",
  "lifecycle": "implemented",
  "created": "2026-09-19",
  "class": "feature",
  "extensions": {
    "r6Organization": {
      "sourcePath": ".agents/notes/2026-09-19-agent-note-note-drawer-underline-tabs-black-tray-and-markdown-toolbar--b327657e.md",
      "sourceHash": "7c52ccfda1657263ebc402bfb9437d4041c0adb39e5ae165645268a844631123",
      "originalBodyHash": "cf0d758d02e322aa3a33bd5b03d944b7bc8c4971d861e510a26545e7b069ad2f",
      "category": "formal",
      "reason": "Retains the source decision in implemented lifecycle; body documents Note drawer underline tabs, black tray and Markdown toolbar. No age-based archival.",
      "edits": [
        "Rebased Markdown destination: ./2026-09-19-runtime-drawer-cards-resize.md -> ./2026-09-19-runtime-drawer-cards-resize--faacdaf7.md",
        "Rebased Markdown destination: ../bug-fix/2026-09-18-markdown-preview-local-assets.md -> ./2026-09-18-markdown-preview-local-assets--64286344.md",
        "Removed redundant Agent Note title prefix",
        "Removed lifecycle duplicated by frontmatter"
      ],
      "baseline": {
        "revision": "d59d9a8808cf2e3a2f02520144d8371a20ebdf56",
        "path": ".agents/notes/implemented/feature/2026-09-19-note-drawer-markdown-toolbar.md",
        "sourceHash": "fcf37322fb908d2bdf8af2939f3d43da0e21353c5eb5f4f492e2e1efd96be853",
        "originalBodyHash": "0c0f7cf74513b7e2ae49202ca1fa2badc872c802c1254d8990879f52093898f0"
      }
    }
  },
  "updated": "2026-12-12T05:32:43.864Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/7dc80fca-946c-43a9-af33-9678cb667737"
}
---
# Markdown 文稿编辑与草稿归属

[Markdown 工具](markdown-pane-entry.md)已迁入工作台。文稿由 DraftCard 管理，与工程 Note 分开保存。底部抽屉只承载运行监控。

## Problem

终端草稿曾与工程 Note 共用相似命名，编辑器也曾与运行监控共用底部抽屉。用户需要在切换会话后继续编辑原文稿。

## Decision

[Markdown 面板](../../../../src/renderer/src/components/MarkdownPane.tsx)读取[DraftCard 状态](../../../../src/renderer/src/stores/draft-card.ts)，按显式文稿范围选择内容。编辑器保留格式工具、快捷键、列表编辑和预览。底部抽屉只承载运行监控。

## Alternatives considered

按终端实例持有草稿会让关闭终端影响文稿生命周期。把个人草稿写进工程 Note 则会混入模块关系和项目版本管理。

## Consequences

关闭面板只撤掉展示，删除文稿是单独操作。切换项目不自动改变当前文稿归属。持久化范围和窄窗口行为见[独立 Markdown 面板](markdown-pane-entry.md)。
