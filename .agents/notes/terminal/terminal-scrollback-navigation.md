---
{
  "schema": "harness-note/2",
  "id": "e73d58a8-5464-4351-ab2f-f609a952d43f",
  "kind": "requirement",
  "lifecycle": "accepted",
  "created": "2026-10-22",
  "updated": "2026-12-12T18:07:36.018Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/bdd26e4e-8207-4c1f-8ea3-21f450ee7570",
  "codeRefs": [
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/components/CLITerminal.tsx",
      "role": "entry"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/lib/terminal-tui-wheel.ts",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/components/TurnChangeIsland.tsx",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/components/TerminalScrollControls.tsx",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/lib/terminal-navigation.ts",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/components/ConversationNavigation.tsx",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/components/chat/VirtualHistory.tsx",
      "role": "implementation"
    }
  ]
}
---

# 终端原生滚动与 island 快速翻屏

## Expected behavior

JanusX 保留各 CLI 的原生终端渲染方式，Codex/Claude 可继续使用原生全屏 TUI 与底部固定输入区。普通滚轮直接可用，现有文件 island 上方独立放置向上、向下两个快速翻屏按钮，点击一次翻屏，按住连续滚动。用户已修订范围：移除此前的滚动历史／全屏模式选择，以及 JanusX 会话阅读、搜索和放大面板。当前按钮表示快速滚动，精确跳转上一条／下一条提交暂缓，不能将二者混称。

## 调查结果

JanusX 使用 node-pty/ConPTY 与 xterm。调查基线的启动管理器继承进程环境并合并终端 env，当时 Codex/Claude 预设没有强制切换滚动模式。前端保留 5000 行普通缓冲历史；`globals.css` 对备用屏幕显式设置滚动条透明和不可命中。备用屏幕本身没有正常的宿主历史范围，所以移除隐藏规则不能恢复 TUI 内部历史。main 的 100 万字符 ANSI 重放缓冲是原始流，不能当作完整会话正文或稳定的历史行索引。

本机隔离配置、虚构 API key、不可用的本地 API 地址、node-pty 与真实 Chromium xterm 对照结果如下。Claude 恢复的是自建 30 轮合成 transcript，没有提交模型请求或读取真实会话；正常启动对照为 100 列 × 30 行，再缩到 45 列 × 18 行。

| 引擎及条件 | 观测结果 | 能说明的范围 |
|---|---|---|
| Claude Code 2.1.308，全屏，`CLAUDE_CODE_NO_FLICKER=1` | 备用屏幕、mouse tracking any、baseY=0；PageUp 改变可见历史，Shift+PageUp 不改变 | 历史归 TUI 管理，不能直接用 xterm 拖动定位 |
| 同版本 Claude，经典，`CLAUDE_CODE_NO_FLICKER=0` | 普通缓冲、mouse tracking none；同一组合成正文产生 baseY=250，缩窄后 baseY=623 | 可以建立真实宿主滚动范围；动态输出、输入区固定、长会话闪烁仍待验收 |
| Codex CLI 0.163.0，默认 | 备用屏幕、mouse tracking any、baseY=0 | 在隔离启动的 Windows sandbox 选择界面确认模式，未进入模型轮次 |
| 同版本 Codex，`--no-alt-screen` | 普通缓冲、mouse tracking none；缩窄后 baseY=16 | 启动选项确实改变宿主缓冲；尚未验证长会话完整滚动与重排 |

官方资料也明确这些模式的区别：[OpenAI CLI reference](https://developers.openai.com/codex/cli/reference/) 说明 `--no-alt-screen`；本机 `codex --help` 明确其保留 scrollback。[Claude fullscreen](https://code.claude.com/docs/en/fullscreen) 说明 `CLAUDE_CODE_NO_FLICKER=0` / `CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN=1` 使用经典模式，普通 PageUp/PageDown 在全屏内滚半屏，Ctrl+Home/Ctrl+End 跳到开头/最新。[terminal configuration](https://code.claude.com/docs/en/terminal-config) 提醒经典渲染可能闪烁或发生滚动位置跳动。采用模式前需确认当前版本能力，不全局改写 CLI 用户配置。

调查基线的滚轮转换对鼠标跟踪 TUI 使用对数压缩并限制最多九次报告。在固定 16px 行高下，单次 120px / 1200px 输入分别换算为三次/七次报告；实际报告数还受真实行高和累积余量影响。`scrollSensitivity=1.15` 与 `fastScrollSensitivity=5` 属于宿主滚动路径，不会自动加速这条 TUI 报告路径。

独立 Chromium 探针加载生产 `terminal-tui-wheel.ts` 与 `globals.css` 后确认：普通缓冲上滚有效，Alt+滚轮加速；Windows Shift+滚轮不纵滚。备用屏幕普通 PageUp 发出 `ESC[5~`，Shift+PageUp 被 xterm 消费且无 PTY 输入；Alt+滚轮只改变报告的修饰位，未增加报告数；Shift+滚轮没有报告。因此先前提出统一使用 Shift+滚轮加速、Shift+PageUp 翻 TUI 的建议不成立，不能直接写成通用快捷键。

另有环境边界：当前调查 shell 带 `TERM=dumb`，原样继承时 Codex 先停在终端能力确认，不能把这轮结果算作渲染验证。显式传 `TERM=xterm-256color` 后得到表中结果。JanusX 的 `name: 'xterm-256color'` 不代表 Windows 子进程环境已被覆盖；现已在管理器明确声明子进程能力 env。该现象不证明用户运行中的桌面应用也带 `TERM=dumb`。

外部 PowerShell 窗口的宿主种类、CLI 实际渲染模式及用户 profile 尚未现场对照，不能断言它与 JanusX 保留了同一份历史。已证实的是 JanusX 内部模式差异和输入路径，不是用户外部宿主的唯一根因。

## 当前实现

启动不再注入 Codex 的 `--no-alt-screen` 或 Claude 的经典／全屏切换环境变量，不修改 CLI 用户配置。管理器声明子进程能力 `TERM=xterm-256color`、`TERM_PROGRAM=JanusX`，保留用户其他环境。模式选择、会话正文 IPC 和阅读面板均已移除。已有进程保持当前模式和草稿，恢复原生启动方式作用于之后新建的进程。

`TerminalScrollControls` 在至少一个方向可以翻页时显示两个 32px 宽的翻页按钮。普通缓冲还没有滚动历史时收起整组按钮，备用缓冲保留 CLI 翻页。主指针按下立即翻屏，320ms 后开始每 120ms 重复，松开、pointercancel、丢失捕获、窗口失焦、页面隐藏、切换 pane／标签／工作区或卸载时停止；键盘激活仅翻一次。点击恢复同一 xterm 焦点。普通缓冲通过既有滚动意图控制器调用 `scrollPages`，上滚后保持阅读位置，新输出不拉回底部；顶部／底部根据真实缓冲边界禁用对应按钮。终端未就绪时两个按钮禁用。

隐藏工作区改变尺寸后，xterm 可能先更新缓冲末行，再更新滚动条。当前选择跟随输出时，如果第一次滚动后视口仍落后，控制器同步滚动条并重试到底部。手动上滚仍固定原行，备用缓冲保留 CLI 的滚动行为。浏览器回归在有 2,000 行历史的终端上缩小隐藏工作区，切回后检查末行提示符和零次重放。[滚动意图](../../../src/renderer/src/lib/terminal-scroll-intent.ts) · [工作区切换回归](../../../tests/e2e/terminal-tab-performance.spec.ts)

全屏备用缓冲不具有宿主历史范围：开启鼠标协议时，在当前 xterm 屏幕中心发送半屏距离的原生 wheel，由已有适配转换为 CLI 鼠标报告；屏幕坐标与行数每次读取，适应分屏缩放。没有鼠标协议时发送原生 PageUp／PageDown。备用缓冲中两方向保持可用，边界由 CLI 决定；不根据 baseY=0 推断没有历史。终端仍决定如何响应，不能保证每个 CLI 都实现历史滚动。

滚轮按真实行高线性换算，每事件最多 48 次报告；Alt 加速 5 倍，总上限 120 次，小幅触控板保留余量。Alt 仅作为宿主手势，不附带到 CLI 鼠标修饰位，Ctrl／Meta／Shift 保留原路径。备用缓冲的 Shift+PageUp／PageDown 在 keydown 转发普通翻页键，避免 xterm 吞掉；普通缓冲仍用 xterm 快捷键。普通缓冲保留真实滚动条；备用缓冲不伪造比例或可拖动范围。

布局及文件面板由 [turn island](../workbench/conversation/terminal-right-island-turn-history.md) 负责。滚动组和文件岛间隔 8px，全屏 TUI 与无历史终端贴右缘，只有普通缓冲存在历史时才向内避让 22px，保留可拖动轨道。避让依据缓冲事实，不随滚动条的 hover／淡出状态跳动。贴边时仅左侧圆角，避让时使用完整圆角和边框；文件面板展开时滚动组仍独立可操作。收起按钮改为向右箭头，与面板从左向右缩回的动作一致；点击范围 28×28px，点击后恢复原终端焦点。宽度与总高度受当前 pane 约束，窄 pane 可手动打开文件面板；不会修改 pane 树、PTY 尺寸或重启终端。

## 取舍与后续

按缓冲和鼠标能力适配，避免为每个 CLI 维护脆弱的启动模式开关及提示符识别。代价是全屏滚动边界和实际步长由 CLI 决定，JanusX 无法提供可靠比例轨道。精确上一条／下一条提交需要稳定的各 CLI 能力接口；出现可验证的公共协议或适配需求时再设计，不用普通上／下方向键猜测，避免影响输入历史或草稿。

### 上一条／下一条提问能力核查

用户最初认可探索点击按能力跳到上一条／下一条提问、按住继续快速滚动，不支持的 CLI 保留翻页。完成以下核查后，用户明确选择继续保持当前翻页设计与长按持续操作，本阶段不接入提问跳转适配。保留原生全屏、草稿与多分屏适配，不重新引入 JanusX 会话阅读面板。

2026-10-22 使用本机 Claude Code 2.1.308、Codex CLI 0.163.0、自建 30 轮合成会话和独立 home，在真实 node-pty/ConPTY + Chromium xterm 中核查。配置不使用真实凭据，模型端点指向不可用的本地地址；没有提交模型提问或操作现有用户终端。正常尺寸为 100×30，Codex 快捷键面板另外放大到 120×50，随后两者均缩到 45×18。

| 引擎 | 原生能力和实测 | 对拟议按钮的限制 |
|---|---|---|
| Claude Code | `Ctrl+O` 进入原生 transcript 后，`{` / `}` 跳到上一条／下一条提问；宽屏顶部提问按 28→27→28 变化，窄屏按 30→29→30 变化 | transcript 隐藏输入框，退出保留草稿并回到聊天底部；跳转位置不能随退出带回聊天视图，所以不能用“进入→跳转→立即退出”维持固定输入区 |
| Codex CLI | 官方交互说明和本机 `/keymap` 的 153 个可配置动作中未找到对应的提问跳转；原生 pager 列出行／页滚动、首尾定位、搜索。普通全屏翻页在 45×18 下保留底部输入区和草稿 | 当前没有验证到可直接绑定的精确跳转动作，不能将翻页、文本搜索或输入历史恢复宣称为提问跳转；结论限于该版本的已公开及已检查能力 |

Claude 的普通聊天 PageUp 同样保留固定输入区和草稿，但没有验证到同视图的提问跳转。`{` / `}` 仅在 transcript 上下文有上述语义，不能直接向未知状态的 composer 注入。Codex 的输入历史搜索、恢复旧提问或双 Esc 编辑／分叉也不是只读浏览的替代方案。取得会话文件中的消息顺序，不等于取得 CLI 自己管理的历史滚动坐标；扫描 xterm 当前屏、猜测提示符或反复滚动寻文不构成可靠通用接口。

因此，“两个 CLI 均精确跳提问且输入框始终可见”的完整目标目前没有可靠的原生接法。Claude 单独适配其原生浏览视图需要接受输入框暂时隐藏，并可靠识别浏览／编辑上下文及自定义快捷键，本阶段不实施。用户确认优先保留固定输入区与跨 CLI 一致性，现有两个按钮保持点击翻页、长按持续滚动，不能静默改成一套未经支持的按键宏。

官方依据：[Claude fullscreen](https://code.claude.com/docs/en/fullscreen)、[Claude keybindings](https://code.claude.com/docs/en/keybindings)、OpenAI Docs 的 [Codex developer commands](https://learn.chatgpt.com/docs/developer-commands?surface=cli#cli-interactive-shortcuts)。调查保存了官方原文、本机帮助及 keymap 截图；没有发现能力不等于证明不存在任何未公开实现。

### 双模式输入导航复核（2026-11-11）

双模式的结构化消息身份并不提供原生 TUI 的阅读坐标。输入刻度和悬停预览可以共用消息记录；留在原生终端中点击任意输入并可靠定位，仍需逐引擎验证，不能用终端提交时的光标位置代替消息锚点。本次仅验证能力，不改产品导航与既有验收范围。

复现入口为 `node scripts/native-input-navigation-probe.mjs`，可追加 `claude`、`codex`、`pi` 或 `opencode` 单独运行。证据写入忽略目录 `artifacts/native-input-navigation/`，包含逐步屏幕 JSON、截图、ANSI、报告、OpenCode OpenAPI 与另行生成的 Codex app-server schema。使用独立临时 home、真实 node-pty/ConPTY 和 Chromium xterm；Claude/Pi 恢复自建 30 轮历史，Codex 通过 localhost Responses 夹具生成 16 轮历史。没有使用真实账号、模型服务或已有用户会话。宽屏 100×30，Claude/Pi 另测 45×18。

| 引擎 | 本次实际证据 | 对任意输入点击跳转的判断 |
|---|---|---|
| Claude Code 2.1.319 | 全屏 `Ctrl+O` 后 `{`、`}` 的首个可见输入按 28→27→28 变化；窄屏仍可移动。退出浏览器保留 `DRAFT_NAV_CHECK`，但回到聊天底部 | 仍只验证了原生 transcript 内跳转；未获得保持普通聊天输入区的消息定位接口 |
| Codex CLI 0.166.0 | 恢复 16 轮真实本地夹具历史，普通 PageUp 能滚动且保留草稿。`/keymap` 实际显示 154 个动作；分别搜索 prompt、previous、scroll、message，只有 prompt stack、输入历史、翻页和队列编辑等动作。当前生成的 ClientRequest schema 未发现 TUI 阅读位置或消息滚动命令 | 在已检查的原生动作和协议中仍未找到按消息身份定位；不能把该负面证据推广为所有未公开实现均不存在 |
| Pi 0.85.1，全屏模式 | 独立配置 `tuiMode=fullscreen`，Ctrl+Up/Down 移动原生语义提问边界，宽窄屏保留输入框和草稿。Home 可到顶；窄屏从顶连续四次 next 落到输入 03，部分相邻操作仍停靠同一输入的不同渲染行 | 比 Codex/Claude 有更直接的原生适配基础，但不能假设 N 次按键等于第 N 条消息；尚未验证按消息 ID 的直接寻址、当前阅读身份回读及工作中并发输出 |
| OpenCode 2.2.5 | 启动隔离服务并认证读取 `/openapi.json`；未发现 TUI scroll/jump 定位端点，`session.view` 只标记 idle 已读，terminal 系列属于 persistent PTY | 本次仅检查服务协议，没有执行恢复长会话后的 TUI 按键实验，不能据此判定其所有原生快捷键均不支持 |

Pi 的语义边界在本机安装的 `pi-tui/dist/tui-alt-screen.js` 中由渲染内容的 OSC133 prompt 标记查找，不是公开的消息 ID→阅读位置映射。重复正文不作为身份依据，`/tree`、恢复输入历史、编辑／分叉也不算只读定位。Pi 常规模式、DSH 原生 TUI、恢复分页、compaction、运行中输出、自定义键位和产品实际双模式桌面组合均未验收。此次证据不支持承诺所有原生终端统一实现任意输入精确跳转；对话视图的消息定位仍可独立建设。

### 对话模式输入刻度导航（已实施）

用户在原生 TUI 复核后明确将本功能限定为对话模式，并在讨论后确认记录左侧独立细刻度方案。对话正文左侧增加按输入导航的刻度，保留右侧滚动条：刻度负责按提问定位，滚动条负责连续阅读及长回答内部拖动，不用刻度替换滚动条。当前已接入对话显示层，原生终端导航保持原有范围。

- 每次已提交且进入会话消息记录的用户输入对应一个刻度，沿输入顺序以 18px 固定间距排列，不按回答长度分配位置。刻度列在消息阅读区内垂直居中，不延伸到输入框旁。
- 常态为低对比度灰色短横线；当前阅读轮次的刻度略长、略亮，以主题中性色 `--interaction-accent` 轻微突出，键盘焦点使用同一颜色。右侧滚动条可在空闲时淡出。
- 鼠标靠近刻度列时增强可见性和命中范围；悬停某条刻度显示该次输入前 3～4 行。悬停只预览，点击才跳转，鼠标经过不改变阅读位置。
- 点击后将对应输入定位在阅读区上方，下面接对应回答；暂停跟随新输出，沿用“回到最新”入口。手动阅读时，刻度高亮随当前轮次更新。
- 刻度列最多展示 12 条的高度，超过后独立滚动，仍保留每条输入的直接选择。当前项变化时尽可能滚至列中央；滚动刻度列不改变正文阅读位置。

以上方向已在现有主题内实施，定位使用稳定消息身份并适配虚拟列表，不依赖正文匹配；具体规则与验证边界见下文。右侧合并轨道和圆点目录是讨论过的备选，当前选择左侧细刻度。本方案不扩展至原生终端，也不将下方既有终端验收项视为此功能已完成的证据。

### 对话输入导航实现与分屏适配

`AgentSessionPane` 在消息阅读区左侧接入 `ConversationNavigation`，实时视图从当前快照的 `userMessage` 建立索引；同轮多次输入分别可选，待发送队列不计入，历史截断提示继续保留。右侧滚动条、输入框和原生终端维持各自职责。入口与虚拟列表均反向注释到本 Note。

[分页历史](../../../src/renderer/src/components/ConversationHistoryBrowser.tsx) 也提供左侧刻度，仅索引已加载页面中的提问。分页视图按行虚拟化，每条提问按原生消息 ID 定位，后续回答和过程行对应最近一次输入。点击刻度到达页边缘时暂停自动翻页，手动滚动后恢复。翻页后刻度随缓存范围更新，单条全文阅读不显示刻度。回到最新恢复实时视图的导航和草稿。

`VirtualHistory` 提供会话内按轮次键与消息 ID 定位的接口，先挂载目标轮次，再将对应用户消息尽可能对齐阅读区上方 12px；最新轮次仍走正常流，导航和编辑各最多额外固定一个历史行。ResizeObserver、正文结构变化与滚动校正共同处理动态高度，不靠固定等待时间或正文匹配。点击暂停跟随，手动滚轮、触摸、指针操作及阅读按键取消定位，“回到最新”清除目标并恢复跟随；隐藏视图、会话替换或目标移除使旧请求失效。

当前刻度依据阅读区顶部 16px 参考线之前最近的用户输入判定；参考线位于长回答内时使用所属轮次及其输入顺序。常态刻度低对比度，当前项使用主题中性色，悬停与键盘聚焦显示至多四行纯文本预览。空正文保留附件输入提示。

分屏适配以每个 pane 的实际阅读区 ResizeObserver 测量为依据，不依赖整个窗口宽度。轨道宽 24px，居中列表最大高度取 216px 与阅读区高度减 24px 的较小值；每条刻度固定 18px，一条对应一次输入。列表独立滚动并阻止滚动链传入正文；当前项、阅读区高度或输入数量变化时，将当前刻度尽可能移至列表中央，首尾按实际滚动范围停靠。

预览在所属阅读区内绝对定位，按当前宽高限宽、限高及上下停靠，不跨入相邻 pane 或输入框；无需 portal。预览位置跟随刻度列滚动，目标刻度离开可见列时隐藏。正文窄屏左侧留出轨道空间，右侧连续阅读轨道保留。拖动分隔线、输入框增高或窗口缩放时，阅读中的已挂载消息按稳定身份和可见偏移同步恢复，避免延迟恢复覆盖下一次滚动；主动跳转期间由目标实测几何继续校正。每个实例独立拥有高亮、浮层和定位状态，跨 terminalId 与会话不复用。刻度支持键盘聚焦、Enter／Space 定位及 Esc 关闭预览，不改写草稿；动效遵循减少动画偏好。

初版验证覆盖长历史未挂载定位、重复正文、同轮多输入、目标之前内容变高、流式更新、回到最新、短历史和视图切换；分屏覆盖 230px 宽容器、小高度、容器宽高变化、左右与上下双 pane，检查浮层边界、草稿及阅读状态隔离，并回归共享虚拟列表和输入编辑。`conversation-navigation.spec.ts`、`conversation-virtual-history.spec.ts` 和 `conversation-input-editing.spec.ts` 最终共 14 项通过，轮次投影单测 2 项通过；strict-unused 类型检查、三个变更 TSX 的 ESLint、双语检查、生产构建及 diff 检查通过，Note 检查 0 错误、17 条既有跨仓库链接诊断。产物在忽略目录 `artifacts/input-navigation/`，最终 Playwright 输出为 `final-verified/`，截图包括深色正常视图及纸色双 pane。尚未执行打包 Electron 现场使用、三层嵌套分屏或真实延迟图片加载验证；这些边界不以终端既有 AC 替代。原生终端 AC-6 状态不变。

2026-11-11 将 dev 工作区基于 `ed66abc0` 的后续输入刻度及侧栏指示颜色改动同步至 SuperAgent 分支，六个实现／测试文件与来源一致。以 `JANUS_E2E_PORT=41756` 执行 `npx playwright test tests/e2e/conversation-navigation.spec.ts tests/e2e/sidebar-design.spec.ts tests/e2e/conversation-virtual-history.spec.ts tests/e2e/conversation-input-editing.spec.ts --project=island --workers=1 --output=artifacts/dev-cursor-sync/playwright`，28 项通过，覆盖三主题、1／4／12／13 条刻度、长列表独立滚动、当前项居中、键盘及减少动画偏好、窄分屏和侧栏拖拽反馈。严格类型检查、两个变更 TSX 的 ESLint 与 diff 检查通过；Notes 校验 340 篇、0 错误、17 条既有外链诊断。Main 查看了深色四条刻度、窄短窗及纸色收起侧栏截图；这是浏览器夹具验证，未重新构建安装包或验收真实桌面。

## Acceptance criteria

用户于 2026-10-22 修订 AC-1～AC-6 的范围，以下是当前验收：

- [x] AC-1: 保留 CLI 原生启动模式，移除模式选择与 JanusX 会话阅读面板；普通滚轮无需先操作 island。
- [x] AC-2: island 上方两个按钮支持点击翻屏和按住连续滚动；松开、取消、失焦及终端切换停止，键盘激活一次。
- [x] AC-3: 普通缓冲按真实边界滚动，全屏优先鼠标协议、无鼠标时翻页；不伪造比例轨道，不宣称精确提交跳转。
- [x] AC-4: 单 pane、左右不足 240px 宽与上下小高度分屏均可操作；面板展开不改变 PTY 几何，状态和输入按 terminalId 隔离。
- [x] AC-5: 按钮保留同一终端实例及输入焦点，普通缓冲新输出保持阅读位置；文件 latest/history 功能继续可用。
- [ ] AC-6: 打包 Electron 内真实 Codex／Claude 及其他 CLI 的持续长输出、原生固定输入区、草稿、复制、缩放和滚动边界通过现场验收；已有会话不静默重启。

## Verification

调查证据位于忽略目录 `artifacts/terminal-scroll-investigation/`：`probe.cjs`、`results.json`、各模式 `.ansi` 为真实 CLI／PTY／xterm 对照；`xterm-controls.cjs` 和 `xterm-controls.json` 为加载生产滚轮代码和样式的浏览器探针。继承 TERM 的受阻结果单独保存为 `inherited-term-results.json`。首次 seeded Claude 探针后本机二进制版本发生变化，下一次启动报 216，该未完成轮不计入矩阵；后续完整四模式结果记录 2.1.308／0.163.0，并在子进程设 `DISABLE_AUTOUPDATER=1`。这些调查没有提交模型请求。

提问跳转核查证据位于其 `prompt-navigation/` 子目录：`native-probe.cjs`、两份 `*-prompt-results.json`、ANSI 与截图记录真实 CLI 状态；`node artifacts/terminal-scroll-investigation/prompt-navigation/verify-observations.cjs` 的八组观测断言通过，结果在 `verified-observations.json`。已查看 Claude 窄屏跳转／返回草稿及 Codex 窄屏翻页截图。这些是隔离合成历史的输入导航证据，未覆盖模型持续输出、所有用户快捷键定制或打包 Electron 现场验收，不改变 AC-6 状态。本轮未修改应用实现。

用户确认保持现有设计后，以 `JANUS_E2E_PORT=41743`、`NO_PROXY=127.0.0.1,localhost` 执行 `npx playwright test tests/e2e/terminal-navigation.spec.ts --project=island --workers=1 --output=artifacts/terminal-scroll-investigation/hold-confirmed`，13 项全部通过。现有长按持续滚动、松开／取消停止、失焦及标签／分屏／工作区切换／卸载停止、窄／短分屏与焦点行为均通过浏览器回归，无需新增生产代码。

当前实施的 Vitest 八文件共 45 项通过，覆盖导航注册与释放、缓冲边界、全屏鼠标／翻页、滚轮加速及上限、滚动意图、轨道同步、子进程能力环境、启动和输出调度。命令：`npx vitest run tests/unit/terminal-navigation.test.ts tests/unit/terminal-tui-wheel.test.ts tests/unit/terminal-scroll-intent.test.ts tests/unit/terminal-scrollbar-sync.test.ts tests/unit/terminal-ipc-contract.test.ts tests/unit/terminal-launch.test.ts tests/unit/terminal-output-scheduler.test.ts tests/unit/terminal-officecli-path.test.ts --reporter=dot`。

浏览器使用生产 React／xterm 和模拟 IPC，环境 `JANUS_E2E_PORT=41739`、`NO_PROXY=127.0.0.1,localhost`。当前导航 13 项与文件 island 回归 10 项由 `npx playwright test tests/e2e/terminal-navigation.spec.ts tests/e2e/turn-changes.spec.ts --project=island --workers=1 --output=artifacts/terminal-scroll-investigation/edge-verified` 全部通过。覆盖点击／长按／取消、失焦和切换停止、真实鼠标报告、无鼠标翻页、焦点与输入流、普通缓冲位置保持、左右不足 240px 宽和上下小高度分屏；新增双主题全屏贴右缘、latest/history 按钮收起恢复焦点及回普通缓冲后实际拖动轨道。布局操作前后创建／关闭／fit／resize／replay 与终端行列数保持一致。已检查纸色／深色、窄／短分屏截图。此前 `native-controls` 中另 4 项标签性能测试通过，本轮样式修复未重复该套件。输入草稿证据来自同一保留的模拟 PTY 输入流，并非真实 CLI 草稿截图。

`npm run typecheck:strict-unused`、`npm run i18n:check`、六个变更实现文件的 scoped ESLint、`npx electron-vite build --outDir artifacts/terminal-scroll-investigation/build-check` 和 `git diff --check` 均通过。`npm run check:notes` 检查 303 个 harness Notes，0 错误，17 条既有跨仓库链接诊断；测试文件由 ESLint 既有 ignore 排除，未计为 lint 通过。已检查窄分屏纸色和小高度深色截图。构建输出在隔离 artifacts，不替换运行中的 portable。未执行真实模型持续输出、外部 PowerShell 宿主对照或打包桌面现场验收，AC-6 保持未验收。
