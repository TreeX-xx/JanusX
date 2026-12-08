---
{
  "schema": "harness-note/2",
  "id": "9108f4a9-39d6-5d2a-9a6b-5b79bbef493a",
  "kind": "decision",
  "lifecycle": "implemented",
  "created": "2026-09-19",
  "class": "feature",
  "extensions": {
    "r6Organization": {
      "sourcePath": ".agents/notes/2026-09-19-agent-note-workspace-row-actions-menu--9108f4a9.md",
      "sourceHash": "fb3466abacd5a73ff7cb4ce85e6ac9acfc8189616cdadbdcc0abd2eff951534e",
      "originalBodyHash": "ac65a63161190c9ff14d4bcd0b9b4156efdb9c30ddc5f4fcfa84ba5444cc5237",
      "category": "formal",
      "reason": "Retains the source decision in implemented lifecycle; body documents Workspace row actions menu. No age-based archival.",
      "edits": [
        "Rebased Markdown destination: ./2026-09-21-workspace-row-hover-reveal.md -> ./2026-09-21-workspace-row-hover-reveal--ce93b420.md",
        "Removed redundant Agent Note title prefix",
        "Removed lifecycle duplicated by frontmatter"
      ],
      "baseline": {
        "revision": "d59d9a8808cf2e3a2f02520144d8371a20ebdf56",
        "path": ".agents/notes/implemented/feature/2026-09-19-workspace-row-actions-menu.md",
        "sourceHash": "23e0ed223a56a5722f594016994aa323ef7da64df15890cbd45edced4616036d",
        "originalBodyHash": "b88230f826f6f391008b3a35a5e6d77522b0111f30f07f4ceeabd6e7dcfb3867"
      }
    }
  },
  "updated": "2026-12-08T07:15:58Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/dc1aca7c-408f-406d-add4-ba78d556b662"
}
---
# Workspace sidebar action menus


## Problem

Workspace groups, workspaces, linked worktrees and recent sessions all have row actions. Separate menus placed those actions at different positions, used different item spacing and handled keyboard focus differently.

## Decision

Workspace groups, workspaces, linked worktrees and recent sessions use `SidebarActionMenu` for their row actions. Each row reserves a 24 × 24 px trigger in the same column, inset 6 px from the trailing edge. Hover or keyboard focus reveals the ellipsis. It stays visible while open and on touch screens. Worktree and group counts share the slot with the trigger on pointer devices.

The menu opens 4 px to the right of the button with their top edges aligned. The panel is 236 px wide, has 6 px of padding and an 8 px corner radius. Each action is at least 30 px high, with 4 px between actions. The shared `ActionMenu` component owns the surface, focus and dismissal. It measures the actual panel, including actions that arrive after opening, and keeps an 8 px margin inside the window. Sidebar actions use text labels aligned to one inset. A new row marks its container with `data-sidebar-action-row` and passes its label, buttons and optional count to `SidebarActionMenu`. Theme tokens supply the border, background, shadow, hover and destructive colors.

Click, Enter or Space opens the menu and focuses its first enabled action. A second click on the trigger closes it. `Shift+F10` on a row and right-click on a group header open the same anchored panel. Escape returns focus to the trigger. Clicking outside dismisses the panel. Workspace folders toggle children, and selecting a workspace name activates and expands it.

Workspace deletion uses the [shared confirmation surface](../../../src/renderer/src/components/common/PromptDialog.tsx). It names the workspace, describes the effect on terminal sessions and the workspace record, and identifies the project files that stay on disk. Focus starts on Cancel, and the deletion requires activating Delete. While the request is pending, the dialog shows progress and blocks repeated actions. A failed request keeps the workspace visible and shows a retry message. The sidebar updates the workspace list after the host confirms deletion.

## Alternatives considered

Passing a placement prop at each call site fixed the recent-session menu, but the workspace still had an independent panel and the worktree could still inherit a downward-opening toolbar menu. A sidebar-specific entry point makes the right-side placement part of the component contract. Viewer toolbars share the popup implementation and keep their below-button placement.

## Consequences

The item list remains owned by its feature. The shared menu handles opening, focus, dismissal, viewport bounds and the panel surface. Layout tests compare all four triggers and panels, including the first action’s inset and height. The [row reveal behavior](./workspace-row-hover-reveal.md) keeps labels in place when the trigger appears.
