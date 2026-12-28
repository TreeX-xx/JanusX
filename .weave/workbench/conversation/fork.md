---
progress:
  stage: done
  summary: "本地 Codex、Claude Code、OpenCode 支持从回复或侧聊创建原生分叉。侧栏显示来源和主线。工具箱与会话工具栏共用右侧分叉审查，支持带回草稿、审查代码与本地合并。Janus 与项目 SuperAgent 可检查分叉，经用户确认后设置主线、合并或中止本次冲突。"
id: workbench-conversation-fork
role: requirement
state: confirmed
inputs:
  - playwright.config.ts
  - src/main/git/fork-review.ts
  - src/main/ipc/llm-handlers.ts
  - src/main/ipc/terminal-handlers.ts
  - src/main/llm/chat-orchestrator.ts
  - src/main/llm/fork-tools.ts
  - src/main/llm/on-demand-tools.ts
  - src/main/sessions/opencode-sessions.ts
  - src/main/sessions/session-registry.ts
  - src/main/terminal/claude-conversation.ts
  - src/main/terminal/claude-fork.ts
  - src/main/terminal/claude-side-chat.ts
  - src/main/terminal/codex-fork.ts
  - src/main/terminal/codex-side-chat.ts
  - src/main/terminal/conversation-fork.ts
  - src/main/terminal/fork-quotes.ts
  - src/main/terminal/native-side-chat.ts
  - src/main/terminal/opencode-conversation.ts
  - src/preload/index.ts
  - src/renderer/src/components/AgentSessionPane.tsx
  - src/renderer/src/components/ConversationFork.module.css
  - src/renderer/src/components/ConversationFork.tsx
  - src/renderer/src/components/ConversationForkGit.tsx
  - src/renderer/src/components/ConversationForkReview.tsx
  - src/renderer/src/components/ConversationHistoryRow.tsx
  - src/renderer/src/components/ConversationMessageActions.tsx
  - src/renderer/src/components/ConversationSideChat.tsx
  - src/renderer/src/components/GlobalToolsLayout.tsx
  - src/renderer/src/components/PaneContentPicker.tsx
  - src/renderer/src/components/Sidebar.module.css
  - src/renderer/src/components/Sidebar.tsx
  - src/renderer/src/components/SidebarRecentSessions.module.css
  - src/renderer/src/components/SidebarRecentSessions.tsx
  - src/renderer/src/components/janus/JanusChat.tsx
  - src/renderer/src/components/janus/ToolCallCard.tsx
  - src/renderer/src/components/janus/islandInteraction.ts
  - src/renderer/src/components/janus/janusRuntimeState.ts
  - src/renderer/src/components/janus/styles/18-janus-conversation.css
  - src/renderer/src/components/janus/useJanusChat.ts
  - src/renderer/src/extensions/builtins.tsx
  - src/renderer/src/i18n/locales/en/terminal.json
  - src/renderer/src/i18n/locales/zh-CN/terminal.json
  - src/renderer/src/i18n/types.ts
  - src/renderer/src/lib/conversation-fork.ts
  - src/renderer/src/lib/sidebar-session.ts
  - src/renderer/src/lib/tools-motion.ts
  - src/renderer/src/lib/workspace-pane.ts
  - src/renderer/src/right-tools/types.ts
  - src/renderer/src/services/llm.ts
  - src/renderer/src/stores/conversation-fork.ts
  - src/shared/conversation-fork.ts
  - src/shared/ipc/llm.ts
  - src/shared/ipc/session.ts
  - src/shared/ipc/terminal.ts
  - tests/e2e/builtin-extensions.spec.ts
  - tests/e2e/conversation-fork.spec.ts
  - tests/e2e/desktop-conversation-fork.spec.ts
  - tests/e2e/island-harness/codex-conversation.tsx
  - tests/e2e/island-harness/sidebar.tsx
  - tests/e2e/island-harness/tool-palette.tsx
  - tests/e2e/sidebar-design.spec.ts
  - tests/e2e/tool-palette.spec.ts
  - tests/unit/conversation-fork.test.ts
  - tests/unit/llm/chat-turn-guard.test.ts
  - tests/unit/native-side-chat-cli.test.ts
  - tests/unit/opencode-sessions.test.ts
  - tests/unit/right-tool-state.test.ts
  - tests/unit/terminal-sidebar-visual.test.ts
  - tests/unit/worktree-git.test.ts
checks:
  native:
    proof:
      basis: 7cbc1538f2e15d2a53fcdee6952b136a3c3aa017fc53ca32c6b6b2d0c8df9fca
      method: "在隔离目录使用本机 Codex、Claude Code、OpenCode 与本地模拟模型运行 native-side-chat-cli.test.ts，对应的六个场景通过。验证回复起点、侧聊转换、续接后历史隔离及 OpenCode 侧聊选定模型。运行 conversation-fork.test.ts 与 conversation-fork.spec.ts，检查起点变化、重复点击、保留侧聊和重试。"
      result: pass
    expect: 可从已完成的原生历史回复分叉或把已完成的侧聊转成独立会话。保留起点之前的上下文和已选侧聊，排除之后的主线对话。失败不清理原侧聊，过期和重复操作不能创建错误的会话。
  continuity:
    proof:
      basis: 13594d9ece5c06df5b7a0098279c4967ec6918e3497920dabffb250863ca58fd
      method: "运行 conversation-fork、agent-session-registry、terminal-sidebar-visual 和 opencode-sessions 单元测试，验证分叉归属、主线、关闭恢复和检查点隔离。运行 sidebar-design、sidebar-collapse、quick-split 与 recent-sessions 界面测试，检查层级连线、拖动排序、跨工作树来源、状态和星标。Electron 验证关闭后从原会话重新打开分叉。"
      result: pass
    expect: 会话可单独续接，侧栏和审查能识别来源与分叉。同一工作树内相邻的分叉显示层级关系，拖动后保留顺序，分离的分叉仍可辨认来源。可在保留原会话的前提下切换主线，草稿、审批及运行中的任务不串用。
  review:
    proof:
      basis: a5c1022d5968adffa3edb8c65e2aa995e74ac5b04e4a45d5f5cc8a2855a0fa86
      method: "运行 conversation-fork.spec.ts，核对两个入口、侧聊图标、多个分叉分别编辑、更新回复时保留编辑焦点、收起后重新检查提交、延迟切换保护和窄窗返回。运行 builtin-extensions、tool-palette 和 global-tools，验证停用与恢复、重复打开和三种主题。桌面中文演示核对面板、差异、带回草稿及未自动发送。"
      result: pass
    expect: 工具箱和对话工具栏打开同一个右侧分叉审查面板。能切换分叉、查看来源与更新后的结论，保留编辑中的文字，确认后只追加到原会话草稿。收起或换会话后旧合并确认失效，窄窗可返回对话。
  worktree:
    proof:
      basis: f26b8ded10ce3b5b7ad945106483a074fbfc5336710bf241689783dc489f77da
      method: "运行 worktree-git.test.ts 与 conversation-fork.test.ts，使用临时仓库核对独立工作树、未提交内容、忽略文件保护、提交过期、目标变化、冲突与中止。桌面 desktop-conversation-fork.spec.ts 打开代码差异后确认本地合并，读回原分支内容。共享目录界面测试确认无合并按钮。"
      result: pass
    expect: 分开说明对话和代码起点。独立工作树可以查看文件变化、审查差异，核对目标和版本后由用户明确合并，冲突可中止。共享目录不提供重复合并。
  janus:
    proof:
      basis: eb9260b0b90868c6f26c37dad4597b1d185f889ca294c8bd613930a9ade31a5a
      method: "运行 chat-turn-guard.test.ts 和 conversation-fork.test.ts，核对普通聊天与 SuperAgent、只读、项目和窗口隔离、运行中会话、一次性预览、设主线、合并和中止。desktop-conversation-fork.spec.ts 用本地模拟模型驱动真实 Electron 和 Git。先取消并检查原分支未变，再在聊天里直接发出合并请求，用 Tab 和回车确认，核对操作结果、原目录文件及面板刷新。"
      result: pass
    expect: Janus 对话和项目 SuperAgent 可检查当前项目的会话分叉。明确请求操作时，用户核对目标并确认后才能设主线、合并或中止本次冲突。只读、跨项目、取消、重复答复及过期预览不能修改项目。合并后同步刷新面板，保留工作树且不推送。
---
# 原生会话分叉与汇合审查

来自 [Kettu 调研](../../planning/kettu.md)。2026-12-26 确认优先开发。用户可以从已完成的回复另试方案，也可以将有价值的侧聊转成可独立继续的会话。分叉独立保留，汇合时由用户决定采用哪些结论和代码。

沿用[原生会话](native-chat.md)的终端和引擎身份校验、[续接规则](../../sessions/records/resume.md)与[工作树交付](../../workspace/worktrees/lifecycle.md)。引擎不支持的起点不静默改为最新一轮。需要带入摘录时明确显示方式。会话主线的选择不改变 Git 分支。

## 从哪里分出

在本地 Codex、Claude Code、OpenCode 的对话视图中，从已完成回复旁点击「从这条回复分叉」，或在侧聊完成后点击侧聊右上角、收起按钮左边的分叉图标。该按钮只显示图标，悬停或键盘聚焦时提示「转为分叉」。创建窗口显示起点摘录、引擎、目录和可选择的代码基线。分叉可以命名，同名默认名称会自动加序号。侧聊有待发送的草稿、引用或正在导入的文件时，先处理这些内容。转换失败可重试，原会话和已有侧聊继续保留。

- Codex 按选定回合创建持久线程，并在副本上复核最后一个已完成回合和回复 ID。支持分页历史。临时侧聊按侧聊开始时的历史起点重建，已完成问答以文字引用带入，不重发提问。审查时可展开引用，图片和附件需重新添加。引用过长时保留原侧聊，提示用户选择需要的内容。
- Claude Code 按原生记录中的回复 UUID 分叉。恢复历史用绝对轮次和可见文本定位，实时回复需要唯一匹配。共享目录可以直接继续侧聊原生会话，换工作树时按最后一次已完成回复另建副本。
- OpenCode 校验历史终点和副本中的对应消息。转换时从临时侧聊另建会话，核对目录和原会话权限后才清理临时会话。续接兼容新旧会话表并存的本地数据库。
- 仅在引擎能确认会话及起点时创建。远程会话和未接入分叉的引擎不展示入口。引擎历史已变或无法验证指定位置时停止，用户可以重新选择。

## 如何汇合

侧栏保留工作树分组、会话序号和拖动顺序。相邻的原会话与分叉用细线连接，最多缩进两层。跨工作树、排序分离、超出两层或来源已关闭时，在分叉标题下显示来源。重开后按原节点、原生线程和目录核对关系。星标放在主线标题后，右侧保留运行状态。最近会话按原顺序展示，分叉使用分叉图标。

打开右上角「工具箱 → 当前项目 → 分叉审查」，或在原会话、分叉会话的对话工具栏点击分叉审查图标。两个入口共用右侧面板。窄窗会展开为整页，可返回对话。没有分叉时，可从最近一条完成的回复创建。创建时再弹出命名与选择代码位置的窗口。

面板跟随选中的本地会话。可查看来源、切换直接分叉、重新打开关闭过的会话，或设定整组分叉的主线。嵌套分叉先回到直接上级。完成新一轮后更新审查，未编辑时显示最新回复，编辑中的草稿按分叉和回复分别保留。收起面板或切换目标会清除待确认的合并。

「带回结论」可展开分叉起点和原会话最近回复，对照分叉后的回答，修改要带回的内容。最近的验证命令会列出执行状态和可用的输出片段，测试结果以实际日志为准。已关闭会话能提供的历史回答可能只有摘录。确认目标线程后才将文字追加到原草稿。保留已有文字，用户自行发送。

「代码变更」可起草限定范围的审查请求并放入分叉草稿，也可打开现有 Git 面板。两种代码位置有不同的交付方式。

- 共享目录适合讨论。两个会话编辑同一批文件，修改即时可见，无需合并。
- 独立工作树从当前本地分支的已确认提交创建。历史回复只决定对话上下文，不回退文件。未提交的改动和被忽略的本地文件留在原目录。审查将已提交、未提交和未跟踪的文件分别标识，按需加载文本差异。
- 合并需要用户再次确认。核对仓库、两个目录、分支、两端提交、未提交内容、被忽略文件的覆盖风险和会话运行状态。只合并已审查的提交到本地原分支，保留工作树，不推送。冲突可在原目录解决，或在本次应用运行期间中止经核实属于这次操作的合并。重启后可用 Git 处理未结束的合并。

## 让 Janus 操作分叉

在「代码变更」中点击「交给 Janus」，将带分支名的请求追加到 Janus 输入框，保留已有文字，用户确认后自行发送。也可在普通 Janus 对话或项目 SuperAgent 中直接说「只检查当前分叉，列出合并前要处理的问题」「把这个分叉合回原分支」「将当前分叉设为主线」或「中止这次分叉合并」。

- 发送时记录当前原生会话及面板选中的分叉。未打开面板时优先用当前分叉，原会话只有一个直接分叉时自动选中。有多个候选时先列出供选择。工具只能访问当前已绑定项目的直接关系，不能接受任意项目路径、Git 命令或远程目标。
- `conversation_fork_inspect` 返回会话名称、分支、提交、文件概况和阻碍原因。工具不向模型传递会话正文和完整补丁。普通闲聊不加载工具。只读请求和计划模式只可检查。
- `conversation_fork_request` 使用本轮最近一次检查生成的一次性预览。桌面根据实际审查结果生成确认卡。合并卡显示分叉、目标目录、两端分支和提交号。自动运行模式也需确认。取消后本轮不再请求，下一条指令重新检查。设主线只更改会话标记。
- 执行前重新核对发起窗口、项目、权限、会话和两端提交。任一会话还在运行时暂缓操作。发现冲突时显示相关文件，用户可另行确认中止当前实例发起且仍能验证的合并。操作后刷新分叉审查。

## 回归入口

原生测试使用临时用户目录和本机模拟模型服务。`tests/unit/native-side-chat-cli.test.ts` 通过 `JANUSX_TEST_CODEX_BIN`、`JANUSX_TEST_CLAUDE_BIN`、`JANUSX_TEST_OPENCODE_BIN` 选择本机 CLI。桌面验收使用 `tests/e2e/desktop-conversation-fork.spec.ts` 和显式指定的 Codex CLI。本地模拟服务驱动 Janus 的两次工具调用，在临时 Git 仓库验证取消、重新请求和键盘确认。工具授权与窗口校验见 `tests/unit/llm/chat-turn-guard.test.ts`。常规测试另覆盖注册表恢复、草稿核对、侧聊失败重试、窄窗与深浅主题，以及临时 Git 仓库的合并和中止。
