<p align="center">
  <img src="./docs/assets/readme/janus-header.svg" alt="The Janus companion with its stacked, clipped-corner panels beside the JanusX pixel wordmark" width="300" />
</p>

<p align="center"><a href="./README.zh-CN.md">中文</a> · <strong>English</strong></p>

# JanusX

JanusX is a desktop workbench for coding with AI agents. The sidebar groups sessions by project and Git worktree. Run Codex, Claude Code, and a shell in split panes. Open files, Git diffs, and live React previews in the same workbench.

[Download for Windows](https://treex-xx.github.io/JanusX/) · [Download for macOS](https://github.com/TreeX-xx/JanusX/releases/tag/v0.9.10) · [All releases](https://github.com/TreeX-xx/JanusX/releases)

<p align="center">
  <a href="./docs/assets/readme/en/workbench-hero.png"><img src="./docs/assets/readme/en/workbench-hero.png" alt="Fieldnotes shows recent sessions in the sidebar, an idle Claude Code terminal with Opus 5.5 on the left, and a new Codex conversation with GPT-6.2 Astra on the right." width="1000" /></a>
</p>

## Terminals and conversations

- **Split the workspace.** Drag a session to the edge of a pane to work side by side. Open another Git worktree to keep branch changes separate.
- **Switch views.** In supported CLIs, move between the native terminal and conversation view within the same session. Read replies, inspect files changed in a turn, and respond to approval requests.
- **Preview replies inline.** Ask the assistant for a Markdown code block labeled `mermaid`, `chart`, or `html`. Zoom into diagrams or explore HTML with inline styles and native controls. The HTML preview blocks scripts and external requests. Select **Source** to read or copy the original code.

Try asking “Return this JSON in a chart code block” with `{"type":"bar","labels":["Mon","Tue"],"data":[12,18]}`. Change `bar` to `line` or `pie` for a different view. Hover over a point or focus the chart and use the arrow keys to inspect values.

## Right-side tools

### File tree

Search the current worktree and double-click a file to open it beside your session.

<a href="./docs/assets/readme/en/file-tree.gif"><img src="./docs/assets/readme/en/file-tree.gif" alt="Search the file tree for release.md and open the release checklist in the workspace." width="1000" /></a>

### Git

Read a diff, stage the change, and inspect the files in earlier commits from the same panel.

<a href="./docs/assets/readme/en/git.gif"><img src="./docs/assets/readme/en/git.gif" alt="Open the retry.ts diff, stage the change, then inspect a commit in Git history." width="1000" /></a>

### Automations

Open Automations from the toolbox to group reminders and code reviews into cards. Give each task its own schedule, or run it immediately and inspect the result. Scheduled tasks run while JanusX is open.

<a href="./docs/assets/readme/en/automations.gif"><img src="./docs/assets/readme/en/automations.gif" alt="Edit the release reminder schedule, run the task manually, and check the completed run." width="1000" /></a>

## SuperAgent, Blueprint, and Design

Enable these plugins in **Settings → Plugins**.

### SuperAgent

Open SuperAgent from the Janus Island. Independent questions can run side by side while an analysis is in progress. Delegate work and follow progress and reports in the Workers panel.

<a href="./docs/assets/readme/en/superagent.png"><img src="./docs/assets/readme/en/superagent.png" alt="The SuperAgent workspace shows four example topics in a grid beside three Worker cards." width="1000" /></a>

### Blueprint

Browse project modules and read their Notes next to the project map. Open a module to see the requirements, decisions, and other Notes it owns.

<a href="./docs/assets/readme/en/blueprint.png"><img src="./docs/assets/readme/en/blueprint.png" alt="The Fieldnotes Blueprint shows six modules and six Notes grouped by type, with the release gates requirement open." width="1000" /></a>

### Design

Open Design from the toolbox and select a JSX or TSX component. See edits in the live React preview and reference an element in the current session.

<a href="./docs/assets/readme/en/design-iphone-workbench.png"><img src="./docs/assets/readme/en/design-iphone-workbench.png" alt="Design renders the JanusX iPhone workbench prototype, showing a session list with Codex, Claude Code, and Shell beside the desktop Codex session." width="1000" /></a>

## Get started

JanusX supports Windows 10 / 11 x64 and Apple Silicon Macs running macOS 15 or later. After installation, add a local project, choose a branch, and start a session. The shell is ready to use. For Codex or Claude Code, install and sign in to the CLI first. Configure the model for Janus in Settings.

[Local development](./docs/development.md) · [Contributing](./CONTRIBUTING.md) · [Issues](https://github.com/TreeX-xx/JanusX/issues) · [MIT license](./LICENSE)

“Official release by JanusX” identifies the plugin publisher. See [third-party trademarks](./TRADEMARKS.md) and [software notices](./NOTICE).

QQ group 1125733779 · [Group QR code](https://raw.githubusercontent.com/TreeX-xx/JanusX/v0.9.3/wiki/assets/readme/qq-group-1.png) · [Email the maintainer](mailto:740288105@qq.com)
