---
{
  "schema": "harness-note/2",
  "id": "764d5d26-8d0d-4307-9b77-af3e22e2ac11",
  "kind": "decision",
  "lifecycle": "implemented",
  "created": "2026-09-29",
  "class": "bug-fix",
  "updated": "2026-12-11T02:14:58.940Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/19cd1394-b2cb-4819-8fde-5f12de16574c"
}
---

# Session card surfaces, summary and expansion

## Problem

Dark-only literal fills and white-alpha borders made session content muddy or invisible on the default paper theme. A fixed yellow-brown card later preserved the same excess warmth as the surrounding dock.

### Session list summary prioritizes title and freshness
A collapsed session card shows one title line and a chevron. Engine, progress, freshness, and what the session is about all sit behind the expand, so the list cannot be scanned: identifying a session costs an expand per card, and the collapsed state loses the glanceable summary the dock list exists for. The v6 design in `design/session-mgmt-hifi.html` specifies three always-on rows for exactly this scan.

### Session card expansion and responsive toggles
Session cards need continuous open/close motion without making each toggle render the entire list. Keeping every unopened body mounted adds prompt layout, copy controls and action buttons to large lists. Reopening also used to request the full detail again, including when the prior request was still pending. These costs can delay a toggle independently of the animation duration.

## Decision

The dock uses the shared tool palette and shell canvas. Each session owns a rounded, one-pixel border and has eight pixels of space to the next session. An expanded session has a lightly tinted surface and the same one-pixel border on all four sides. Prompt and recent-turn sheets use the theme’s existing surface mix. The skeleton rows follow the same geometry. Empty states use the shell text, icon, border and standard button tokens.

The entire title and chevron form one keyboard-focusable disclosure. An adjacent View details button opens the reader directly for active and archived sessions. Resume and Continue remain in the expanded body with their existing availability rules. The current turn uses a rounded active fill, a uniform border and a semibold label in both the vertical and horizontal navigation. The sidebar marks the current history entry with a full-row fill. Keyboard focus outlines the whole control. The reading window groups metadata and copy actions under a disclosure and renders questions and answers using the conversation typography. Its turn navigation and keyboard behavior are documented in [windowed session reading](../sessions/records/session-windowed-reading.md).

### Session list summary prioritizes title and freshness
`SessionCard` renders a 13px provider-authored conversation title beside the engine icon, a secondary status and a persistent chevron. Missing titles fall back to the engine name. A muted one-line preview shows the latest discussion, independently of the first prompt; titles are no longer derived by cutting the first prompt. Search covers the title, recent discussion and original first prompt. The detail dialog shares the conversation title, while the original first prompt remains in expanded details. Provider sources, synchronization and cached injection repair belong to [transcript content truth](../sessions/records/session-content-truth-kernel.md). An 11px inherited-font meta row carries engine, optional external-source text and turns, with relative time aligned right. The L2 region keeps cwd/branch and detailed prompt/turn content described in Session list surfaces; checkpoint counts remain absent. The header button links to its expandable body through aria-controls.

### Session card expansion and responsive toggles
`SessionCard` in `src/renderer/src/components/SessionPanel.tsx` uses React memoization with stable parent callbacks; toggling changes props only for the cards opening and closing. Collapsed cards receive no changing live-event tick. The grid wrapper stays mounted, but its body mounts on first expansion and is retained thereafter for reversible exit motion. `.expand` in `SessionPanel.module.css` animates `0fr → 1fr` in 160 ms with `cubic-bezier(0.2, 0.8, 0.2, 1)`; opacity takes 120 ms and the -4 px translation and chevron take 160 ms. Closed bodies remain inert. Reduced motion disables these transitions.

Each card retains one detail-request promise, including its successful result. Reopening reuses pending or completed reads when session identity, updated time, turn count, status, transcript path and the panel event tick are unchanged. Changed summaries or debounced live events trigger another read; the prior preview remains visible during refresh. Null or rejected results clear the cache for a subsequent retry. Effect cleanup prevents superseded results from replacing the current preview. Fetch completion never controls the expanded flag. Surface styling remains owned by Session surfaces derive from the chrome token instead of hand-written literals.

## Alternatives considered

Changing global shell-card would recolor the central paper workspace and unrelated panels. A dedicated tool palette gives new themes one discoverable resource while limiting the change to tool surfaces. Per-component theme-id branches would duplicate palette ownership and make future themes harder to add.

### Session list summary prioritizes title and freshness
- Keep the single title row — strongest case is the smallest chrome and no duplication with L2. The driver that rules it out is scanning: one line forces expand-to-identify on a list whose job is triage.
- Title row shows the full `firstPrompt` while status and counts stay in L2 — strongest case is zero derived strings. The driver that rules it out is width: at dock width a lone long title ellipsizes into uselessness, and the three-row density is the design's actual content.
- Derive the title from cwd/branch instead of the prompt — strongest case is stability, since prompts vary in shape. The driver that rules it out is identity: the prompt is what the user remembers about a session.
- Do nothing / keep the one-line L1 — no code and no derived strings. That is the entire benefit.

### Session card expansion and responsive toggles
- Conditional mount with a keyframe entrance — strongest case is the smallest diff and no retained DOM. The driver that rules it out is the exit: collapse still snaps, and fading in over an instantly-tall block is not an expand.
- JS height measurement (scrollHeight, then transition to auto) — strongest case is animating to the natural height even when content reflows mid-open. The driver that rules it out is machinery: resize handling and transition-end bookkeeping where one CSS property covers both directions.
- `max-height` transition on a guessed ceiling — strongest case is zero structural change. The driver that rules it out is easing distortion: a ceiling well above the body spends most of the duration in invisible height, so the motion reads slow then abrupt.
- Do nothing / keep the pop — no code and no motion cost. That is the entire benefit; the chevron keeps rotating against a body that does not move.

## Consequences

Independent borders keep the full extent of each session visible while its contents expand or collapse. The title and read action share the header width. A narrow dock truncates long titles to one line, and the dialog exposes the title to assistive technology. All three workbench themes use the same semantic tokens for these surfaces.

Browsed cards keep their mounted preview and one successful request until they unmount. Background summary changes can still rerender cards. The first read of a session ledger transfers its saved turns through IPC. Subsequent reads, the transcript cache and the reader’s visible turn count are covered in [windowed session reading](../sessions/records/session-windowed-reading.md).

The browser fixture with 200 summaries verifies a direct read action on a closed card, a single expanded card, rapid close and reopen, retained prose during refresh and keyboard focus restoration. The loading, empty, expanded, desktop reader and 390-pixel reader layouts were inspected on December 10, 2026. Images and local Electron measurements are under `artifacts/session-history-performance/`.

The browser checks compare expanded cards and current turns at 390px and 1000px across the dark, white and paper themes. The selected surfaces have matching borders on all four sides and a different fill from adjacent items. Updated screenshots are under `artifacts/session-selection/`.
