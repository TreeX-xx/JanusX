<p align="center">
  <img src="./docs/assets/readme/janus-header.svg" alt="The Janus companion with its stacked, clipped-corner panels beside the JanusX pixel wordmark" width="300" />
</p>

<p align="center"><a href="./README.zh-CN.md">中文</a> · <strong>English</strong></p>

# JanusX

JanusX is a desktop workbench for coding with AI agents. The sidebar groups sessions by project and Git worktree. Run Codex, Claude Code, or a shell in the center, and open a file, a Git diff, or a live React preview alongside it.

[Download for Windows](https://treex-xx.github.io/JanusX/) · [Download for macOS](https://github.com/TreeX-xx/JanusX/releases/tag/v0.9.10) · [All releases](https://github.com/TreeX-xx/JanusX/releases)

<a href="./docs/assets/readme/en/workbench.png"><img src="./docs/assets/readme/en/workbench.png" alt="The Fieldnotes sidebar shows a Codex session on a fix branch. The conversation about zero-delay retries sits beside a live release checklist component." width="1000" /></a>

## Terminals and live previews

- **Split the workspace.** Drag a tab into a separate pane to keep tests running while you work. Use a separate Git worktree for changes on another branch.
- **Switch views.** In supported CLIs, move between the native terminal and conversation view within the same session. Read replies, inspect files changed in a turn, and respond to approval requests.
- **Preview a component.** Open Design from the toolbox and choose a JSX or TSX file in the worktree. Edits appear in the live preview. Select an element to attach it to the current session.

## Ask Janus about a change

Open a file diff in Git, click Janus in the title bar, and choose **Explain change**. Here, replacing `||` with `??` changes what happens when the retry delay is zero. Click the line reference beneath the answer to jump to the edit.

<a href="./docs/assets/readme/en/git-review.gif"><img src="./docs/assets/readme/en/git-review.gif" alt="Janus explains the staged change in retry.js. Clicking the line reference highlights the edit that preserves a zero delay." width="936" /></a>

You can also move Janus from the title bar to the desktop. When a supported session needs an answer or approval, its notification takes you back to the request.

## Discuss a decision at the roundtable

Enable the Janus Roundtable plugin and start a topic from Janus chat. Read a proposal beside its challenge, then answer the host’s follow-up. The minutes update alongside the discussion. You can trace a statement to its source, adopt a suggestion, and export the minutes as Markdown.

<a href="./docs/assets/readme/en/roundtable.png"><img src="./docs/assets/readme/en/roundtable.png" alt="A roundtable on zero-delay retries, with draft minutes on the left, a proposal and challenge on the right, and the host asking whether to cap retry attempts." width="1000" /></a>

## Get started

JanusX supports Windows 10 / 11 x64 and Apple Silicon Macs running macOS 15 or later. After installation, add a local project, choose a branch, and start a session. The shell is ready to use. For Codex or Claude Code, install and sign in to the CLI first. Configure the model for Janus in Settings.

[Local development](./docs/development.md) · [Contributing](./CONTRIBUTING.md) · [Issues](https://github.com/TreeX-xx/JanusX/issues) · [MIT license](./LICENSE)

QQ group 1125733779 · [Group QR code](https://raw.githubusercontent.com/TreeX-xx/JanusX/v0.9.3/wiki/assets/readme/qq-group-1.png) · [Email the maintainer](mailto:740288105@qq.com)
