---
{
  "schema": "harness-note/2",
  "id": "22f762b8-1b14-522d-a971-b11e2dfc9af6",
  "kind": "decision",
  "lifecycle": "implemented",
  "created": "2026-09-11",
  "class": "feature",
  "extensions": {
    "r6Organization": {
      "sourcePath": ".agents/notes/2026-09-11-agent-note-terminal-sidebar-six-state-expression--22f762b8.md",
      "sourceHash": "8781826eb69b46177ea4ee25cbfd6d9174c0abc47bc010e4d8d0db1301b36e9e",
      "originalBodyHash": "815783edbcc08fb43cf528dab95c84a010b81ab5a6fa8672ae513f1d1274764e",
      "category": "formal",
      "reason": "Retains the source decision in implemented lifecycle; body documents Terminal sidebar six-state expression. No age-based archival.",
      "edits": [
        "Rebased Markdown destination: ./2026-09-19-terminal-status-ring.md -> ./2026-09-19-terminal-status-ring--fc9a87e5.md",
        "Removed redundant Agent Note title prefix",
        "Removed lifecycle duplicated by frontmatter"
      ],
      "baseline": {
        "revision": "d59d9a8808cf2e3a2f02520144d8371a20ebdf56",
        "path": ".agents/notes/implemented/feature/2026-09-11-terminal-sidebar-states.md",
        "sourceHash": "3e69c3a142ef6b5ff98df80659843bbaea006e2fad504771b444f42c10e7a933",
        "originalBodyHash": "fa1ccf7927c30eff871d0b24a9daaf7ed6abfb9fd53e3c7d1bd10152ad3b5ec4"
      }
    }
  },
  "updated": "2026-12-15T05:38:24.747Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/19cd1394-b2cb-4819-8fde-5f12de16574c",
  "relations": [
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/bda5aa81-dc65-4408-9544-60fdfdf8c836"}
  ]
}
---
# 工作区与终端侧栏导航

## Problem

The left workspace sidebar expresses terminal quantity and a three-state badge. `TerminalStatus` in `src/shared/ipc/terminal.ts` holds `wait`, `running`, and `error`, and every hook-derived attention signal collapses into `wait` inside `src/main/ipc/terminal-handlers.ts`. A terminal waiting for a permission grant, a terminal waiting for an option answer, a terminal degraded by a rate limit, and a genuinely idle terminal all render the same yellow pill. Users must open each terminal to find the one that needs action, and stalled approvals sit unnoticed behind the sidebar.

### Terminals as level-3 items grouped under their worktree
The expanded workspace listed worktree rows and every terminal in one flat column, so a terminal gave no signal about which checkout it runs in and the eye had to match full cwd strings across rows. The design reference (`design/session-mgmt-hifi.html`) structures the section in three levels: workspace group, one row per worktree with its terminal count, and a right-offset terms block per worktree carrying a branch line plus that worktree's terminals. Terminal rows also showed only the preset name as a subtitle, dropping the workdir hint the reference renders as `preset · …/<basename>`.

## Decision

`TerminalStatus` carries six values: `wait` means idle at prompt, `running` means a turn is open, `needs-input` means the CLI waits for an option or question answer, `needs-approval` means the CLI waits for a permission grant, `degraded` means the turn failed while the pty stays alive, and `error` means the pty exited non-zero. The main process maps hook payloads to these values in `onResolvedPayload`: `UserPromptSubmit` and opencode busy status set `running`; Claude `PermissionRequest`, opencode `permission.asked`, and Claude notifications with a `permission_prompt` matcher set `needs-approval`; Claude notifications with any other matcher set `needs-input`; `session.error`, `StopFailure`, and synthetic API errors set `degraded`; `orphaned` and non-zero exits set `error`; completions and interrupts settle back to `wait`. The matcher split lives in `getHookRawMatcher`, `isHookApprovalRequest`, and `isHookInputRequest`, so the coordinator approval-versus-attention distinction reaches the sidebar instead of stopping at notifications.

The renderer projects each value with its own color and label in `src/renderer/src/lib/terminal-sidebar-visual.ts`; the terminal row indicator in `Sidebar.tsx` `TerminalStatusLight` is a ring whose shape and motion per state are owned by [terminal status ring](../terminal/terminal-status-display.md), with the running orbit sweep and the attention pulse kept. The workspace badge aggregates with priority `error`, then attention, then running, then idle, and renders one dot per live group plus a `total · running · attention · errors` tooltip. In the worktree list, attention changes update the status ring in place. The preview distinguishes requests for approval from requests for input. The `wait` label changes from waiting to idle in both locales so idle never reads as pending work.

### Terminals as level-3 items grouped under their worktree
`Sidebar.tsx` groups terminals by worktree before rendering. `groupTerminalsByWorktree` matches `terminal.cwd` against each worktree path across separators and Windows case, and terminals with no match fall back to the main worktree, so worktrees created outside JanusX and non-git checkouts keep every terminal visible instead of losing rows. Each worktree keeps a branch-first row and a shallowly indented terminal group in opening order by default. Worktrees without terminals render the row alone; the empty hint stays for terminal-less sections.

The expanded sidebar uses one leading icon per level. The workspace folder toggles its children, the branch glyph identifies the checkout, and each terminal keeps its preset icon and status ring. Indentation and a thin guide connect the terminals to their worktree. Workspace and terminal labels use the 13px interface font, and branch labels use 12px. Paths, preset labels and the branch start point remain in tooltips; repeated path subtitles and branch explanation rows are removed. Worktree counts are plain numbers, with at most one compact shared status ring for approval/input, errors or degraded operation in that priority order. Running and idle states remain visible on individual terminals. The active workspace and branch use text weight and contrast. The current terminal or navigation page has a filled row. Hover raises foreground contrast and reveals available row actions, so the current selection stays visible as the pointer moves through the sidebar. `Sidebar.module.css` owns these styles, fixed-slot hover actions and the dark-theme Codex icon correction. Keyboard focus, workspace drag insertion markers, grouping feedback and rename borders use the neutral `--interaction-accent` token in docked and floating views; terminal status colors retain their separate semantics.

Selecting a workspace name also expands its children. Clicking the folder, or pressing Left or Right on a focused workspace row, changes expansion independently of selection. A linked worktree shares its trailing slot between its terminal count and an action menu for shipping and deletion. Groups, workspaces, linked worktrees and recent sessions use the [shared sidebar action menu](workspace-row-actions-menu.md).

A workspace group uses one button for its stacked folders and name. Renaming selects the name with the same theme-aware text highlight as the conversation input. Opening the group fans the folders apart as the member list expands and fades in. Closing reverses the motion, immediately removes members from keyboard navigation and releases their worktree watches when the transition finishes. Left and Right fold and unfold the group while keeping focus on its name. On the first worktree read, the sidebar shows available terminals immediately and uses a loading placeholder when the list has no content yet. Reduced motion switches the fold immediately and keeps the placeholder static. [Group control](../../../src/renderer/src/components/SidebarWorkspaceGroup.tsx) · [Sidebar interaction tests](../../../tests/e2e/sidebar-collapse.spec.ts)

Terminal rows are draggable keyboard-accessible navigation targets. Click, Enter or Space activates the existing pane tab through `setActiveTerminal`; background entries first restore their owning workspace snapshot. The file-tree scope follows the same worktree grouping as the displayed terminal, including terminals launched from checkout subdirectories. Switching workspace invalidates the editor file cache and uses guarded file-tree loading. Navigation does not launch or kill PTYs. Hover or keyboard focus reveals the full title, available recent question or excerpt, engine, status, last changed file or working directory and available activity time. The 200 ms preview does not activate a terminal or move it in recent history.

Each worktree numbers its rows from 01 by current position. Dragging onto the upper or lower half of another row in the same group previews insertion above or below it. Dropping there reorders the sidebar only. Escape cancels the move. Dragging to a pane still uses the terminal ID. A closed row leaves no gap and a new terminal goes last.

The sidebar keeps a manual list of terminal IDs per workspace and worktree in memory, outside the collapsible rows. Status, focus, native thread changes and workspace switches preserve that order. Restarting restores the default order. A number can now change when a preceding row moves or closes, so users can read the list in sequence while selection, previews, recent visits and panes continue to use terminal identities. The [recognition rules](requirements/session-recognition.md) and [label selection](../../../src/renderer/src/lib/sidebar-session.ts) describe the fallback when a provider title is missing.

The workspace tree tints each terminal visible in the active split with a translucent warm gray derived from the theme's neutral and accent colors. The text has extra contrast on this background, and the focused terminal has a stronger tint. A terminal from another workspace is highlighted under its owning workspace. When a workspace group, workspace or branch is collapsed, its icon takes the same warm gray if it contains a visible split terminal. Switching a pane tab moves its highlight to the newly visible terminal. Merging the panes clears the split colors.

### Sidebar layout and collapse

At window widths of 1100px and above, the expanded sidebar takes 18.75% of the workbench grid, with a 216px minimum and a 280px maximum. This gives nested branch and session names more room. Above the cap, extra width goes to the workspace and its terminal or editor panes.

Folding contracts the sidebar to a 48px navigation rail over 260ms. The workspace canvas slides under the rail from its right edge. At rest, the compact rail and titlebar share the workspace color from top to bottom. Expanding reveals the glass at the saved sidebar transparency. New session, history, toolbox and the footer settings button keep their icon centers at 24px. Text and the project tree fade out as the rail contracts. The titlebar toggle stays within reach of the macOS window controls. Reduced motion applies the final layout immediately.

A stalled transition can leave the sidebar partway open even after the toggle and the saved preference have changed. The [sidebar toggle](../../../src/renderer/src/hooks/useWorkspaceSidebar.ts) allows 360ms for the sidebar, title and background edges to move. It then cancels any unfinished layout transitions so the current preference determines the width. Reversing direction restarts the deadline. Entering narrow mode clears it. This keeps the normal 260ms motion and avoids measuring the layout on every frame. [Interruption test](../../../tests/e2e/sidebar-collapse.spec.ts)

The titlebar and sidebar derive the expanded width from the same CSS viewport measurement during native zoom and restore. The workbench subscribes to changes in the resulting inspector layout. On a plain opaque canvas, the workspace background stays fixed while the sidebar material edge retracts. Native backdrop width updates are needed only for visible frost. Terminal fitting waits for two settled frames before publishing the final PTY dimensions. [Sidebar motion](../../../src/renderer/src/styles/globals.css) · [Dock layout](../../../src/renderer/src/hooks/useWorkspaceDockLayout.ts) · [Terminal fitting](../../../src/renderer/src/lib/terminal-viewport-resize.ts)

Below 1100px the same tree floats below the titlebar with an 8px inset and a maximum width of 198px. Clicking the toggle or activating it from the keyboard opens or closes the overlay. Hover shows the next action in a tooltip. Pressing Escape returns focus to the trigger. Outside clicks and terminal or page selection dismiss the overlay. Opening it reserves zero workspace width. Resizing back to a wider window restores the saved dock preference. Reduced motion disables both transitions. The titlebar button stays in place as the sidebar changes width. Inside the rounded window icon, the left pane fills from the left edge when the sidebar opens and retracts to an outline when it closes. Its background stays transparent. Hover increases the icon contrast and keyboard focus adds an outline. The History navigation item opens the page with its session search field.

Clicking a branch row selects its worktree. When the branch has sessions, its leading icon toggles the terminal list independently of checkout selection. Users can expand a branch to drag a terminal. The launcher and conversation branch pickers use the same icon. Its stem stays fixed while the fork opens outward and folds inward. Reduced motion switches directly between these poses. The selected workspace and branch remain visible while composing. Only a visible session gets the active terminal highlight.

Recent sessions show up to four single-line titles in muted text, each preceded by a subdued 12px monochrome terminal preset icon. Selection, hover and keyboard focus use the same neutral row styles in single-pane and split layouts. Hovering or focusing a title with the keyboard opens a tooltip with the full title, available conversation excerpt, engine, status, project or working directory, branch and pin state. Explicit visits determine the order, with saved conversations filling new lists and pinned rows first. The renderer persists identifiers and preferences locally. Removal hides the shortcut and leaves the conversation in history. The registry reads its cached summaries and resolves live identifiers through the terminal binding. It uses saved terminal membership for a closed terminal only when one record owns that identity. This keeps same-directory sessions distinct and keeps sidebar opening independent of transcript scans.

While the sidebar and window are visible, recent rows and expanded worktree rows share one provider title refresh. The first title and later renames update the existing row in place. A live shortcut focuses its terminal in the owning worktree. A saved closed session opens a read-only page in the main area. The row menu can open just the latest turn. Resume is a separate action when the recorded provider identity supports it. The reader fetches content on demand, and the full history entry opens the existing all-sessions view.

Starting with saved compact navigation defers mounting the project tree until first use. Each project reads its worktrees on first disclosure. An outstanding initial read shows a small animated placeholder. Folding again retains loaded rows, in-flight reads and scroll position. In compact mode the project tree is inert and navigation stays interactive. A closed narrow overlay makes the whole sidebar inert. The titlebar toggle stays mounted and retains keyboard focus. Group and project toggles expose their expanded state. The app store persists sidebar collapse, sidebar and conversation transparency, expanded project IDs and collapsed group IDs under `janusx-workspace-sidebar` in renderer localStorage. Runtime workbench and terminal state are excluded. Malformed data falls back to defaults, and unavailable storage leaves navigation usable for the current session. Pruning runs after the authoritative workspace bootstrap/list update or deletion, never against the initial empty render. These are local interface preferences, not shared project configuration.

## Alternatives considered

- Keep the three-state contract and surface attention through notifications only — strongest case is zero IPC churn and an already shipped toast path. The driver that rules it out is glanceability: toasts fade and the sidebar, the only persistent per-workspace surface, keeps lying about pending work.
- Infer waiting-for-input from pty text patterns — strongest case is engine independence without hook coverage for `janus` and `pi`. The driver that rules it out is fragility: prompt echoes, ANSI repaints, and locale variants produce false positives, while hook matchers already give an authoritative signal for the engines that need it.
- Add a separate attention flag beside the base status — strongest case is backward compatibility for every `TerminalStatus` consumer. The driver that rules it out is dual-source truth: badge, sort and tooltip must then agree on a precedence matrix across two fields, and every future state doubles the matrix.
- Do nothing / reuse the yellow waiting pill — staying put keeps one visual and no migration. The cost is that permission waits, input waits, transient failures, and idle remain indistinguishable, and the reported stall behind the sidebar remains.

### Terminals as level-3 items grouped under their worktree
- Per-worktree expand/collapse state — strongest case is fidelity to the reference chevron interaction. The driver that rules it out is scope: worktree rows never had collapse state, and adding one changes the always-visible contract the single-main fix just landed; groups stay always expanded under the workspace toggle.
- Keep the flat terminal list and only add the badge — strongest case is a smaller diff. The driver that rules it out is the request itself: the flat list is the reported problem, and a badge without grouping leaves cwd matching to the reader.
- Match terminals by exact cwd equality only — strongest case is zero normalization code. The driver that rules it out is Windows reality: git prints forward slashes, the shell keys native separators, and renderer keys arrive lowercased, so exact match silently orphan terminals into the fallback on every Windows checkout.
- Do nothing / reuse — keep one flat column with preset-only subtitles. The cost is checkout attribution left to full-path scanning and permanent drift from the ratified reference.

The native window has a 1000px minimum width. Reserving its last 100px of resize range for the floating sidebar makes that presentation reachable on desktop. The wide rail uses a CSS transition that can reverse mid-flight. Changes to window width update the expanded size directly. Terminal viewport fitting coalesces intermediate resize notifications.

## Consequences

- **Gains**: The activity badge identifies pending work while numbered terminal rows stay in place. `degraded` terminals stay usable because the `TerminalArea.tsx` modal mask still gates on `error` with `errorMessage` or `exitCode` only.
- **Costs and limits**: The `TerminalStatus` union is a breaking IPC change; stale `terminalSnapshots` entries with unknown values fall back to `wait` in `getTerminalStatusVisual`. `shell`, `janus`, and `pi` presets emit no hook events and always render idle; input detection covers Claude notifications only. `degraded` never carries the underlying failure text, which stays in notifications and transcripts — revisit when a bounded failure-reason channel lands.

### Terminals as level-3 items grouped under their worktree（前言）
- **Gains**: terminal ownership and drag identity remain intact when rows move while the list becomes more compact and directly navigable. Repeated technical details move out of the scan path.
- **Costs and limits**: grouping runs per render over small arrays; cwd matching is heuristic and unmatched terminals fall back to main. Hover/focus is required to read paths. The revision uses browser fixtures with real Sidebar and stores; built-app Electron navigation was not exercised. Related ring semantics stay owned by [the status-ring note](../terminal/terminal-status-display.md).

### Terminals as level-3 items grouped under their worktree
2026-10-15 machine checks: `npx playwright test tests/e2e/sidebar-design.spec.ts --project=island --workers=2` passes 6 cases for pane focus, cross-workspace restoration, keyboard operation, stable hover layout, native drag identity and both themes. `tests/e2e/pane-tab-drag.spec.ts` passes all 21 cases in the combined run; the new sidebar drag case initially raced its expand animation, then passed after the fixture waited for finite transitions. `npx vitest run tests/unit/workspace-sidebar.test.ts tests/unit/worktree-store.test.ts tests/unit/terminal-sidebar-visual.test.ts tests/unit/side-panel-collapse-ui.test.ts tests/unit/planche-theme.test.ts` passes 28 cases. `npm run typecheck` and touched-file ESLint pass. The preview uses fixture data; screenshots are at `artifacts/sidebar-design/comparison.png`.

2026-11-04 compact-navigation checks: `npx vitest run tests/unit/workspace-sidebar-preferences.test.ts tests/unit/workspace-sidebar.test.ts tests/unit/workspace-pane.test.ts tests/unit/side-panel-collapse-ui.test.ts tests/unit/terminal-sidebar-visual.test.ts tests/unit/global-tools.test.ts` passes 58 cases. `npx playwright test tests/e2e/sidebar-collapse.spec.ts tests/e2e/sidebar-design.spec.ts tests/e2e/workspace-transition.spec.ts --project=island --workers=1 --timeout=30000` passes 23 cases, including 24 projects at 480px height, keyboard focus, reload restoration, removal cleanup, Chinese summaries, existing background-terminal selection and dark/planche popovers. The first geometry check raced the rail transition; the corrected check waits for finite animations before measuring. A follow-up run of `sidebar-collapse.spec.ts` passes all 8 cases after adding the folded-rail workspace creation scenario. Typecheck, scoped ESLint, i18n key checks, Notes validation and `npm run build:app` pass; Notes retains 17 existing cross-repository link diagnostics and no errors. Screenshots and `build.log` in `artifacts/sidebar-collapse/` use the real Sidebar and stores with synthetic IPC and project data; they do not establish packaged-app restart persistence or real terminal-process behavior.
