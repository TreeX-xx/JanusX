---
id: workbench-appearance-slate
role: requirement
state: draft
rules:
  - workbench-appearance-theme
inputs:
  - src/main/workspace/types.ts
  - src/main/config/service.ts
  - tests/unit/monaco-theme.test.ts
checks:
  ac-1:
    expect: "`planche` opt-in applies to shell via `[data-theme]` with no change to default dark rendering."
  ac-2:
    expect: Setting persists across restart。clearing restores byte-identical dark path.
  ac-3:
    expect: Middle-workspace xterm background follows the theme live without PTY restart or replay loss.
  ac-4:
    expect: Codex `OSC 10/11` probe returns the active theme values (dark stays dark, planche returns paper/ink).
  ac-5:
    expect: Light ANSI palette passes readability check on claude/codex/opencode reference shots (body text WCAG AA at default font).
  ac-6:
    expect: Monaco has a matching light theme。no dark-only color leaks in find widget/selection.
  ac-7:
    expect: "Docs updated: `design/` token table is the single source。note records the 2-step TUI rollout."
---
# 石板色主题与终端配色

应用表面、交互状态、终端背景与文字在同一色系中保持层次，切换主题后已有终端也要更新。
