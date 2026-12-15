---
{
  "schema": "harness-note/2",
  "id": "0cb67585-99d2-49a1-975e-e88fe85e7ed6",
  "kind": "note",
  "lifecycle": "accepted",
  "created": "2026-10-30",
  "updated": "2026-12-15T03:12:28.018Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/6ed59dc7-d4eb-4a6a-a46c-b08f2c086614",
  "tags": ["terminal","conversation","agent","dual-mode"],
  "relations": [
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/e1bdfc5f-a4ff-4dea-b7e3-965ab2ffe161"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/e546b79c-cdf2-49e5-8efd-8dcf5c11b017"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/95ec5f71-33e3-4f71-aa05-d3e725c33b10"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/0cb931e1-e33c-4e38-a9d9-9d652796d935"}
  ]
}
---

# 终端与对话双视图的原生会话、输入和审批

## Intent

同一原生会话在终端和结构化对话间切换。模型调用由原生会话承载，界面根据[引擎能力](../../../../src/shared/conversation-capabilities.ts)提供输入、取消、审批、历史和命令。控制通道无法确认身份时，应保留原终端入口并明确标记不可用的操作。

## 显示模式与控制权

[会话控制](../../../../src/main/terminal/conversations.ts)使用终端与原生会话身份定位执行目标。切换显示方式时保留运行中的进程、审批请求和正在输出的内容。打开第二个 CLI 会创建另一条执行链，不能用来接管原会话。

[消息视图](../../../../src/renderer/src/components/AgentSessionPane.tsx)显示原生事件和可恢复的转录，[输入区](../../../../src/renderer/src/components/AgentComposer.tsx)根据当前会话能力提供操作。每次提交、回答和取消都要绑定对应会话。回执丢失时先核对原生状态，不能重发有副作用的请求。没有可靠控制接口的场景仍需使用终端。

## 消息、工具与历史

正文按轮次与原生消息标识追加，工具调用和输出单独分组。历史转录与实时流重叠时按原生身份核对，不能按文字相同直接去重。遇到输出缺口、重连或会话切换，先验证事件来源再更新显示。用户阅读历史时保持滚动位置。

有待答问题时，界面保留问题、选项和原生请求身份。工具运行中、等待输入、结束与断开分别表示，静默不能当作成功。细节见[工作时间线](requirements/chat-work-timeline.md)和[文件变更历史](terminal-right-island-turn-history.md)。

## 对话模式切换控件

对话模式右上角的「终端／对话」按钮在鼠标设备上默认弱化背景和选中底色，文字使用次级灰并保留当前模式区别。鼠标进入按钮或周围 8px、键盘焦点进入、模式正在切换时恢复清晰；离开且无焦点后等待 400ms，再用 200ms 淡出。按钮尺寸和位置固定，避免缩放造成目标移动或正文跳动。触屏保持完整显示，减少动态效果偏好关闭过渡；终端模式保持原样。样式归 `AgentSessionPane.module.css`，不增加事件监听或计时状态。

## 消息阅读宽度与键盘焦点

欢迎页保持 744px 输入框；有消息后，消息正文最大 880px（外层包含两侧各 28px 留白，共 936px），输入框与底部计划卡片最大 800px，均在当前对话面板中居中并随面板收窄。窄面板继续沿用既有内边距，宽度不依赖整个窗口，避免分屏和右侧工具挤压内容。消息区比输入框略宽，为代码、表格和工具输出留出空间，同时限制长文本行宽。

消息滚动区保留可聚焦语义和原生键盘滚动。点击后按空格会进入键盘焦点状态，使用与主题背景混合的低对比度 1px 内侧轮廓，替代浏览器默认白框；普通鼠标聚焦无轮廓，按钮与输入框的焦点提示不变。实现归 `AgentSessionPane.module.css`。

## 对话交互卡片

登录、目录信任、启动钩子和升级使用阅读区中央的专用卡片，长表单在卡片内滚动。六种受管终端的普通交接提示和操作卡放在消息流末尾，空会话也采用同样的布局。用户可以在处理期间查看历史、编辑草稿或切换到原生终端。适配器确认原生请求完成后移除交接提示并恢复可用操作。

桌面 Codex 的客户端验证和账号令牌刷新由已连接的原生客户端处理。桌面适配器转发其成功或失败回执，审批、提问和其他未适配的请求继续按原生请求 ID 跟踪。切到终端后，已连接过的 Codex 由原生终端显示断线，视图切换本身失败仍由桌面提示。[协议回归](../../../../tests/unit/codex-conversation.test.ts)和[界面回归](../../../../tests/e2e/conversation-notices.spec.ts)覆盖后台回调、终端交接与草稿保留。

macOS 上以 Codex CLI 0.172.0、隔离配置和本地协议夹具验证了实际终端交接。原生终端展示夹具发出的 MCP 表单，按 Esc 取消后返回原线程。夹具发出对应的完成通知，期间模型请求为零。

## 对话直接启动的加载反馈

直接进入对话且原生会话尚未就绪时，显示现有 Agent 图标、细加载环和三条呼吸轮廓，替代单行等待文字与提前出现的欢迎标题。加载期间保留草稿输入，就绪后移除占位；错误、登录、信任与 Hook 确认优先显示实际操作。动画不表达百分比，不设置虚假完成计时；隐藏 pane 暂停动画，减少动画偏好下保留静态占位。沿用 shell 主题变量适配深浅色与窄窗。

加载与欢迎界面共用固定位置的 Agent 图标和自适应网格空间，标题字号与行高一致；两层内容以 220ms 交叉淡化切换，输入框不随占位移除跳动。非活动层立即从无障碍树隐藏，淡出后不可见；减少动画模式直接切换，不延迟真实可发送状态。

验证：6 项启动流程 Playwright 用例通过，含加载到就绪后输入框纵向位移小于 2px、草稿与焦点保留、减少动画及错误退出。深色就绪页及 390px 浅色截图已检查（artifacts/codex-startup/conversation-*.png）。

## 直接进入对话的初始化状态

Codex 直接进入对话时始终保持对话布局，普通连接只显示轻量状态，不展开原生终端。需要账号登录、目录信任或新增／修改 Hook 授权时，由 ConversationStartupPanel 在聊天内容列、输入框上方自然浮现确认内容，不使用弹窗、遮罩、门户挂载或焦点圈定，输入框仍可编辑草稿。确认区使用中性色主要按钮和文字次要操作，API 密钥入口默认折叠。取消暂停启动，继续设置重新显示待确认步骤。ChatGPT 登录打开系统浏览器，API 密钥使用密码输入框且提交后清空，不进入快照或错误诊断。原生确认成功后移除确认内容并继续建立同一 thread，不发送模拟确认按键，不自动授予信任。

对话主输入框和原消息编辑框支持 Ctrl+J 在光标或选区处插入换行，保留 Shift+Enter，不触发发送；输入法组合输入期间不拦截。两个输入框关闭拼写检查、自动纠正和自动大写，避免代码、路径和混合语言出现红波浪线。对话范围内的文本选中、焦点轮廓及启动确认按钮使用随主题变化的中性色，不使用橙色强调。回归检查选区替换、光标位置、连续换行、组合输入、编辑框以及授权等待时继续写草稿。

CodexStartup 在首次 thread 创建前拦截原生 account/read、目录信任专用 config/read 与 hooks/list 的响应。登录通过 account/login/start 和匹配的完成通知，目录信任通过 config/batchWrite，Hook 通过 hooks.state 按用户已审阅的 currentHash 写入 trusted_hash；全部重新读取原生状态后才放行原请求。Hook 来源与命令可逐项展开，配置变化后读回仍未信任则保留错误，不批准新内容。取消浏览器登录调用 account/login/cancel，迟到回调、过期步骤和重复并发操作不能继续启动。启动期间锁定 Codex 的显示切换，隐藏终端只接受设备查询响应；启动完成后恢复双视图切换。终端优先启动保留原生确认流程。显式传递 --cd，确保原生目录确认针对所属工作目录。

兼容依据为 Codex 0.166.0 生成的协议及固定版本 [目录信任](https://github.com/openai/codex/blob/rust-v0.166.0/codex-rs/tui/src/config_update.rs)、[Hook 信任](https://github.com/openai/codex/blob/rust-v0.166.0/codex-rs/tui/src/hooks_rpc.rs)源码；[账号接口文档](https://learn.chatgpt.com/docs/app-server)用于核对登录流程。结构化适配增加了对原生启动请求形状的依赖，升级版本时须重新验证，不解析 ANSI 来猜测授权。其它 CLI 的启动和会话内工具审批不受影响。

验证入口：`npx vitest run tests/unit/codex-startup.test.ts tests/unit/codex-conversation.test.ts --project=unit` 覆盖确认前无写入、取消／继续、过期和并发请求、Hook 哈希、登录完成时序及密钥不进入快照。真实 0.166.0 的 `codex-conversation-cli.test.ts` 使用隔离配置和 localhost 服务验证 API 密钥登录、目录信任、Hook 授权后进入 ready，全程只回传终端设备查询，不输入授权按键。`npx playwright test tests/e2e/codex-conversation.spec.ts --project=island --workers=1` 验证布局、焦点、浏览器入口、取消与草稿；生产构建后 `npx playwright test tests/e2e/desktop-codex-conversation.spec.ts --config playwright.desktop.config.ts -g 'conversation-first startup'` 已通过真实 preload／IPC、目录与 Hook 对话框、草稿恢复及首条消息发送。截图位于 `artifacts/codex-startup/`；真实 ChatGPT 账号浏览器登录、其它 Codex 版本及非 Windows 桌面尚未验收。主 Agent 自检，无独立子 Agent 审阅。

聊天正文链接拦截默认及中键导航：HTTP(S) 通过 openPreviewLink 在系统浏览器打开，点击本机路径时先读取文件类型。普通文件通过 openEditor 打开，目录和 macOS 应用包交给系统文件管理器定位。远端工作区路径沿用编辑器路由。终端对话以所属 cwd 解析相对路径，支持 Windows/Unix 绝对路径、file URL、百分号编码和行号后缀；没有明确工作目录时不猜测相对路径。IPC 失败在原文旁显示错误，不刷新页面。回归入口为 conversation-link 单测及 codex-conversation 单测和浏览器测试；浏览器夹具不等同真实账号首次登录或安装版桌面验收。

首份快照尚未返回与原生连接 starting 均属于初始化阶段，不作为只读能力判定，也不要求用户转往终端。输入框保留可编辑草稿、发送等待连接就绪；模型与思考强度入口先显示禁用的占位标签，接收原生快照后显示实际值并开放受支持的设置。只有快照明确不支持 submit 时显示只读提示，needsTerminal 仍提供终端入口。没有设置能力的引擎也展示原生已返回的模型与思考强度，不推测缺失值或补造修改能力。

回归入口：`npx playwright test tests/e2e/codex-conversation.spec.ts --project=island --workers=1`。新增可控的无快照→starting→ready 流程，检查加载提示、模型/强度同步、草稿保留、发送禁用与真实只读能力；夹具验证不替代真实供应商或 Electron 启动验收。

## 共用新会话与加载兼容

新建会话按项目和工作树保存输入与引用。工作区、显示模式和终端均取自当前配置，分支选择器列出该仓库的工作树。启动动作只准备输入，提交由会话自身处理。在运行中的会话选择其他工作树，会打开对应目录的独立草稿。

普通对话与 SuperAgent 复用 ConversationWelcome。普通终端在首条消息发送前居中展示当前终端类型图标和原有 SVG 字标，下方保留说明、工作区和输入框。不同长度的字标按原始比例适应窄 pane。SuperAgent 使用独立的欢迎标题和 Janus 标识。普通对话的启动状态与就绪文案使用等高叠层，保留加载环、trust/login/hooks 内联确认与减少动态偏好。两个阶段复用同一输入框，保留草稿、引用、焦点及首条消息移动动画。SuperAgent 全屏加载字标、扫描、真实 persistenceReady 守卫、可见计时及后台暂停不变；进入工作区后先等待工作数据恢复，再判断欢迎页。根历史、当前工作区话题（包括暂停／失败输入）、工作流计划、待处理 Worker 决策或错误均优先展示已有内容，不被新会话覆盖。欢迎页只负责呈现，模型、上下文、#／@ 操作仍归原输入框。

## 共用输入选项（2026-11-14）

按用户要求，AgentComposer与SuperAgent的JanusChat共用ComposerOptionTrigger、ComposerOptions和composerOptionIndex，统一按钮、弹层、搜索、供应商筛选／分组、选项行、强度刻度与键盘导航；ConversationInput和ConversationContext继续共用。模型菜单按输入框定位并受可用阅读高度约束，菜单与附件入口互斥，选择后聚焦输入框，Escape恢复触发按钮，草稿始终保留。已应用选项使用aria-selected，键盘预览使用data-active，移动高亮不提交配置。

会话适配继续提供真实模型目录、能力、当前值和提交回调。CLI模型／强度／快速档位仍等待原生确认，失败保留已确认值；SuperAgent按供应商和模型身份保存API选择，现有活动回合沿用原请求。共用界面按实际能力显示选项，不新增模型字段或后台配置协议。旧Island四向键与Tab／Ctrl+P入口保留；SuperAgent搜索输入的左右键保留编辑光标行为，IME确认不提交选项。

Codex 会话的推理强度菜单和 `/effort` 只列出当前模型在 `model/list` 中声明的档位。`persistent` 显示为“持久”，排在 Ultra（超限）之后。切换成功后，输入框边缘的两束珊瑚色流光沿圆角同向绕行两圈，2.4 秒内淡出。启用减少动态效果时只显示静态轮廓。工具栏按原生快照显示 ∞ 和档位名，重新选择当前档位不重播动画。

新组件沿用普通对话的选项布局与主题样式，删除SuperAgent独立模型菜单DOM和样式覆盖。会话输入框的模型、推理强度和分支按钮在悬停或展开菜单时共用模型按钮的圆角底色和过渡。鼠标停留时，原生提示分别显示模型标识、当前强度或完整分支名。指定SuperAgent Bubbles HTML直接打包同一份源码实现，不单独复制菜单。

用户要求统一淡化输入区的聚焦高亮后，主输入框、自定义回答、问题选项、模型／供应商选择和附件入口改用globals.css的conversation-focus-ring／border／shadow派生变量。焦点光圈为1px、30%中性色，外扩1px；主输入框外层微光为5%，问题选项选中底色4%、边框25%。普通对话、SuperAgent及旧Island回答入口共用此反馈，保留焦点和已选身份。三主题的实际计算样式、截图及草稿／回答提交结果在artifacts/question-focus/all-results.json及同目录截图。

淡化样式的验证：SuperAgent模型／问题／底栏3项、普通对话问题与输入区17项分批通过；首个普通对话页面在冷启动加载时超过20秒，30秒限时的单项复验通过，未修改仓库超时配置。三主题原型探针确认1px光圈、1px间距、草稿保留和自定义回答提交，页面错误为0；Main已目视复核。HTML打包与Notes校验通过。本轮只有CSS改动，完整应用构建和类型检查为not-run。

验证：SuperAgent浏览器36项分批通过（整组35项及共享Worker补验1项），模型搜索／供应商筛选／中英文键盘确认、附件菜单互斥、焦点和草稿保留已覆盖；清理旧菜单CSS后，模型与底栏2项再次通过。普通输入／设置／OpenCode与Island选项回归25项分批通过（24项及流式模型菜单补验1项），三主题强度颜色、真实能力限制、拒绝配置保持原值、原生命令与窄窗均覆盖。测试断言对齐现有ConversationNotice的原始详情和欢迎页路径；Worker三主题测试直接读取共享组件，停止查找已退役原型DOM；流式菜单测试不再依赖100ms自动聚焦的时序。相关日志以artifacts/shared-composer-开头，原型11组检查通过且页面错误、外部请求为0。严格未使用类型检查、定向ESLint及build:app通过；ESLint保留JanusChat原有4条中文字面量警告。Notes校验347篇、0错误，17项跨仓库链接诊断保持。Main已目视复核共享模型菜单；未运行真实供应商模型设置或替换安装版。

## 跨工作区分屏的对话草稿

跨工作区分屏保留终端在所属工作区的 `terminalSnapshots` 中，不把它复制进当前工作区的 `terminals`。输入框订阅、终端身份读取、发送和失败消息恢复共用 `workspace.ts` 的 `findTerminalInState`，先查当前终端，再查工作区快照。发送在操作瞬间同步读取最新草稿，避免连续回车重复发送；恢复消息追加到该终端现有草稿，保留用户新输入的文字。

回归入口为 `tests/e2e/conversation-cross-workspace.spec.ts`，使用两个分屏，其中外部终端仅存在于所属工作区快照，覆盖回车与按钮发送、当前工作区草稿隔离，以及失败消息恢复时保留新草稿。浏览器夹具验证前端到发送 IPC 调用的链路，不代表真实模型或桌面拖拽验收。

## 终端对话侧聊

本地 Codex、Claude Code、OpenCode、Pi 和 DSH 的对话页提供「侧聊」。右上角的双气泡图标打开或收起侧聊，展开时保留浅底。首次从顶部打开时引用最近一轮可见问答的摘录。划选消息、代码、历史 diff 或未发送草稿后，可用「在侧聊中问」引用选区。引用可以移除，发送后可展开核对。面板宽度达到 800px 时两边并排，较窄时侧聊占用当前面板。收起后可以继续原来的侧聊，等待首段回复时显示进度。系统启用减少动态效果时使用静态提示。

首次提问从所属终端的原生会话创建子会话，沿用该引擎的登录和工作目录，默认继承主会话的模型和推理强度。子会话以已完成的主回合为上下文，用户可以引用正在生成的主回复片段。追问复用子会话。侧聊默认用于解释问题，子会话独立流式输出和停止。回答支持整段或按选区追加到主草稿，由用户编辑和发送。

侧聊和主对话共用 `ConversationInput`、`ConversationContext` 和选项菜单。Enter 发送，Shift+Enter 或 Ctrl+J 换行。文件和目录可拖入光标位置，也能通过 `@` 或添加菜单引用。粘贴和拖入的附件按主输入框规则展开为路径和已有摘录，Codex 另附符合大小和格式限制的本地图片。子会话仍受各引擎工具权限限制。草稿、引用和上下键回填的提问历史归当前侧聊，主输入框保留原有内容。

Codex、Claude Code 和 OpenCode 可在侧聊输入框下方选择模型和推理强度。切换模型时保留兼容的强度，否则使用新模型的默认值。主进程按原生目录校验选择，仅对侧聊的下一次发送或重试生效，后续追问沿用该选择。无需等待主回合结束。Pi 和 DSH 沿用原生配置。

| 引擎 | 子会话实现 |
| --- | --- |
| Codex | 用同一配置启动独立 app-server，创建临时 thread，按完成的 turn ID 分叉并写入侧聊边界。使用只读沙箱和独立的 turn interrupt。 |
| Claude Code | 从本地 transcript 定位完成的助手消息，CLI 按该消息分叉。后续以子会话 ID 恢复流式 CLI，禁用工具和 Hook。 |
| OpenCode | 通过原生服务分叉，根据原生消息边界排除活动主回合。仅对子会话设置模型和变体，回读确认后提问。子会话使用独立权限和取消接口。 |
| Pi | 通过 SessionManager 从原生分支复制已完成的路径，在专用目录下续用子会话，以独立 CLI 流式输出，禁用工具和扩展。 |
| DSH | 从主 Agent 已完成的日志前缀创建独立 Agent，只在子 Agent 作用域内限制工具、接收输出和取消。 |

主进程按终端控制器和父线程管理子会话，请求 ID 约束回复和取消的投递。切换分屏或重新挂载面板可恢复侧聊草稿和回答。切换原生线程、关闭终端或应用时释放所属子会话。侧聊使用原生 CLI 能力，支持情况以当前 CLI 返回的确认结果为准。

浏览器验证见 `tests/e2e/conversation-side-chat.spec.ts`，主进程归属、并发取消与切换清理见 `tests/unit/native-side-chat.test.ts`。真实 CLI 配本地模型的分叉、续问与主侧隔离验证入口为 `tests/unit/native-side-chat-cli.test.ts`。

侧聊输入、引用、模型切换与重试由 17 项浏览器回归覆盖。原生测试用本地模型夹具通过 Codex 0.170.0、Claude Code 2.1.328、OpenCode 2.3.2、Pi 0.85.1 和 DSH 0.2.2-rc.5 的分叉、续问和侧聊停止。

## 跨会话输入历史

公共 AgentComposer 支持首行 ↑ 回填上一条、末行 ↓ 前进，并在退出浏览时恢复原草稿；历史浏览采用固定快照，不被新记录移动游标。选区、组合输入、带修饰键的方向键、命令菜单与 @ 文件选择保持原行为，回填不自动提交或附加历史附件。历史切换还须通过实际光标与内容排版的可视行检查：显式换行和自动折行后的中间行保留原生方向键编辑；光标在可视首行／末行时才可回填／前进，无法确定光标位置或处于折行交界时优先保留编辑。

2026-11-03 换行与方向键回归：新增浏览器用例在修复前复现第一次换行光标未下移、空行草稿恢复错误及自动折行误触历史。最终 `npx playwright test tests/e2e/conversation-input-editing.spec.ts tests/e2e/conversation-input-history.spec.ts tests/e2e/conversation-inline-reference.spec.ts tests/e2e/codex-conversation.spec.ts --project=island --workers=1 --output artifacts/input-editing/verified` 共 25 项通过，覆盖实际光标移动、连续空行、选区替换、撤销／重做、草稿重建、多行引用、历史回填及原草稿恢复；实际发送文本逐字符核对，不以 DOM textContent 代替换行语义。输入历史单测 4 项、`npm run typecheck` 与两处改动组件的 ESLint 通过。本轮使用 Chromium 浏览器夹具，未重新打包、进行真实桌面会话或中文输入法人工验收。

JanusX 在消息进入待发队列时保存用户原始文本，不保存包装后的文件上下文；记录代表用户输入，不代表模型已接收。历史按 workspaceId、cwd、engine 隔离，独立于 terminalId/threadId，在新会话及应用重启后保留。每范围最多 200 条，全局最多 30 个范围、500000 个文本字符；相邻重复输入不新增，合并浏览按文本去重。存储失败保留内存行为，不阻断发送。附件仅保留当前草稿引用，不从历史重新加载。

本机 Claude/Codex 通过只读 IPC 补入各自 history.jsonl 的末尾至多 1 MiB、最近 200 条有效记录。读取使用终端的 CLAUDE_CONFIG_DIR/CODEX_HOME；缺失、损坏或未完成的行跳过。Claude 按 project 过滤并还原 pastedContents 中的文本；Codex 原生记录只有 session_id/ts/text，没有项目字段，沿用其全局输入范围。远端终端不读取本机历史，远端原生历史导入尚未接入；JanusX 自己保存的对话输入仍按工作区隔离。不会回写原生历史文件，因此不承诺“对话输入 → 原生终端 ↑”同步。历史读取失败不影响正常输入。

实现入口为 `src/renderer/src/stores/conversation-input-history.ts`、`AgentComposer.tsx`、`AgentSessionPane.tsx` 与 `src/main/terminal/input-history.ts`，IPC 只接受终端 ID，不允许 renderer 指定任意历史文件路径。原生历史格式来自本机字段核对，真实 CLI 按键与远端历史未作端到端验证。

验证：2026-11-02，`npm run typecheck` 通过；`npx vitest run tests/unit/conversation-input-history.test.ts tests/unit/conversation-outbox.test.ts` 共 14 项通过；`npx playwright test tests/e2e/conversation-input-history.spec.ts --project=island --workers=1` 共 3 项通过，覆盖 Claude/Codex 重开页面、原草稿恢复、多行与组合输入、命令菜单、原生历史读取和引擎隔离。相关实现文件 ESLint 通过。`npm run check:notes` 为 0 errors，另有 17 条仓库既有外部链接诊断。本次浏览器夹具不代表真实 CLI 或远端端到端验证。

## 对话正文与工作过程

CLI 对话与 JanusX 的普通 Chat、项目对话、运行配置助手共用相邻活动分组和操作摘要折叠组件。助手公开正文（包括 commentary）和最终回答直接显示；连续工具／公开推理从执行中起默认收起。正文、用户消息、阻断错误及图片结果中断分组，过程不跨轮次；不依赖 final_answer 或文本猜测，因此 Codex、Claude、OpenCode、Pi、DSH 使用相同规则。

折叠行优先展示最近仍运行的命令或工具目标，全部结束后保留最后一项操作；后续推理不覆盖工具预览。辅助信息显示活动数、计时、执行／等待／结束状态及局部失败、拒绝、中断和未知状态。单条输出截断显示“输出已截断”，会话历史裁剪仅在顶部提示，不向完整活动组传播。展开先查看活动列表，再展开参数、输出或 diff。新事件和完成不重置用户选择。CLI 对话运行时显示当前操作及整轮耗时，无具体操作时显示“运行中”。步骤更新及展开／收起均保留计时，审批、提问或必须回终端处理时由对应提示接管。审批、提问、阻断错误、图片、文件变更汇总以及 JanusX 的 Note／配置业务结果继续直接可见。状态保存与业务结果边界见 [Chat 工作时间线](requirements/chat-work-timeline.md)。

正文沿用共享 Markdown 排版。原生阶段、工具事件和模型上下文保持原协议语义；本节的展示规则更新下文旧版“公开推理完成后始终直接展开”的描述。

2026-11-03 计时闪烁回归：`npx playwright test tests/e2e/conversation-work-disclosure.spec.ts --project=island --workers=1 --output artifacts/thinking-duration-check` 共 10 项通过，覆盖 Codex、Claude、OpenCode、Pi、DSH 的步骤运行／间歇切换、展开／收起后同一计时节点持续递增及轮次结束移除，同时回归默认折叠、失败提示和审批入口。`npm run typecheck` 与 `npx eslint src/renderer/src/components/AgentSessionPane.tsx` 通过；本轮为浏览器夹具验证，未重新打包或进行真实桌面会话验收。

## 对话上下文、发送意图与差异反馈

2026-11-13 已将 HTML 输入框方案落实到当前 checkout 的普通对话 AgentComposer 与 SuperAgent 根输入框：15px圆角（普通新会话16px）、13px正文、1.85行高、175px最大输入高度，统一浅表面、弱阴影和31px操作按钮。1px灰色分割线与输入文字对齐，颜色混合现有 shell-border 85%与 shell-chrome-raised 15%，聚焦和运行时不变色；桌面左右内缩17px、窄 pane 13px，快捷键提示移至框外下方。沿用生产三主题令牌，不导入 HTML 的固定色值。

发送区按真实可取消状态收敛：空闲只显示向上箭头；运行且无有效草稿时只显示停止；运行有文字或有效引用时显示弱化停止与主发送。停止保留未发送草稿，补充发送后恢复单个停止。原生斜杠命令、能力限制、审批／问题守卫与实时投递路径保持，后台任务仍可停止；新布局不引入新的排队或暂停语义。 SuperAgent 的能力差异与完整证据归[界面决策](../../agent/superagent/superagent-interface.md)和[本轮验证](../../agent/superagent/superagent-verification.md#双模式输入框落地2026-11-13)。

长对话输入隔离：`AgentComposer` 单独订阅草稿并负责输入框高度调整；`AgentSessionPane` 仅浅比较订阅工作区、路径、进程、初始视图和阅读位置，不订阅整个终端对象。逐字输入不再触发历史消息分组、diff 统计或节点构建。草稿仍同步写回原 store，发送与队列恢复直接读取最新值，保持重建恢复和连续发送语义。历史 DOM 常驻开销进一步由共用 `VirtualHistory`、最新轮次正常流和折叠内容按需渲染处理；机制、测试与剩余边界见[长对话显示与滚动](../long-session-performance.md)。

验证：`conversation-typing-isolation.spec.ts` 使用 100 轮、400 条含工具与 diff 的合成记录，通过夹具 getter 统计历史正文读取。相同 31 字符逐字输入，修复前读取 62,000 次，修复后为 0；同时验证草稿重建恢复和发送。计数来自开发模式 StrictMode 浏览器夹具，不是现场输入延迟或整应用加速比。

输入框快捷面板锚定在输入框左上方，模型面板宽度上限 360px，添加上下文一级菜单上限 280px，窄窗随输入框收缩。斜杠与工具栏模型入口均提供搜索。无查询时定位当前模型，当前项使用中性行底色、字重、右侧勾选和 `aria-selected`，键盘待选择项使用行底色。斜杠模型页支持返回指令列表，提交失败保留原选择。

`@` 文件、`#` 工具和 `/` 指令共用[候选弹层](../../../../src/renderer/src/components/ComposerSuggestions.tsx)。宽度上限均为 360px，竖向候选行高 44px。标题说明候选类型，顶部显示键盘提示，表面和高亮采用当前工作台主题。高度随条目数收缩，上限为 300px 并受输入框上方的实际空间约束。长列表在弹层内滚动，输入框位置保持。SuperAgent 的 Worker、引擎和工具选择使用同一弹层。`/model`、`/effort` 与对应的工具栏入口沿用同一外框，模型保留搜索和供应商分组，强度继续横向排列。

「+ → 引用文件」提供目录搜索，直接键入 `@` 用草稿中的查询筛选同一列表。两种入口均可进入子目录或引用整目录，选定文件后回到正文。直接键入 `@` 或 `#` 后，方向键移动候选，Enter 或 Tab 确认，Esc 或点击弹层外收起并保留草稿。布局与文件、指令交互由 `tests/e2e/conversation-composer-layout.spec.ts`、`conversation-context.spec.ts` 和 `conversation-commands.spec.ts` 覆盖。

工程对话通过加号、剪贴板、系统拖放和 `@` 插入文件或目录。文件标签出现在正文指定位置，前后的文字说明它的用途。再次插入同一文件会生成独立引用，拖动、撤销和发送保留每次出现的位置与顺序。草稿及引用跨 pane 重建保留，发送失败可显式恢复。

引用可包含任意大小的磁盘文件。主进程登记原路径和可读元数据。没有磁盘路径的剪贴板文件按 1 MiB 分块写入本机附件目录，完整写入后才返回路径。原生会话和 SuperAgent 共享此入口。持久化引用只保存元数据，已完成的剪贴板副本保留给历史回看。

预算用于读取和交付。图片超过 8 MiB 时，输入框显示文件引用和打开入口。较小的 GIF、SVG 与常规图片沿用现有图片预览。普通文件及已发消息中的文件标签可打开统一文件窗口。Codex 只补充提交预算内可读的 PNG、JPEG 和 WebP，最多 8 张、合计 10 MiB；其余引用仍在正文原位。其他引擎接收路径或选区，能否读取由本次会话的工具能力和权限决定。传输文本沿用 32000 字符上限，展开超限时优先保留正文和行内路径。

后续预览从当前文件窗口选取截图区域、GIF 帧、SVG 源码、文档页和表格范围，仍在光标处插入同类引用。交付记录需显示实际发出的路径、派生图或片段，跨环境文件需确认目标可读或经用户选择转移。原件与派生内容的版本快照、存储去重和缓存清理随这些能力接入。

2026-11-23 验收覆盖 44 项对话浏览器用例、1 项 SuperAgent 上下文浏览器用例和 25 项相关单测。浏览器确认超过 10 MiB 的图片与 10 个文件按正文顺序发送，同一 SVG 可重复插入并独立预览。另在 macOS Electron 隔离环境中使用真实文件选择器、preload 和 IPC，确认超过 11 MiB 的磁盘文件引用原路径，剪贴板文件完整分块落盘。未调用真实模型供应商。

文件树拖入工程对话或复用该输入组件的 SuperAgent 时，先读取结构化拖拽数据。如果自定义格式丢失或内容为空，只有当前渲染进程存在正在进行的文件树拖拽，且落下时的纯文本与源文件引用相符，才使用拖拽开始时保存的文件信息。新拖拽开始、引用插入、拖拽结束或窗口失焦时清除旧记录。系统文件列表继续走附件导入，输入区按鼠标落点插入文件引用。macOS Electron 隔离测试覆盖自定义格式完整、内容为空、格式丢失和外部文件列表四种场景，另通过 16 项单测和 32 项浏览器回归。

内联编辑器由浏览器保存选区与原生撤销栈；草稿仅存文本及引用标记，不存 HTML。引用元数据在草稿生命周期内保留以支持撤销，发送只采用正文仍存在的引用；全选覆盖或删除不会附带隐藏附件。同一编辑器复制／剪切粘贴保留已知引用，跨会话粘贴回退为可读路径文本。普通富文本粘贴只接收纯文本。Ctrl+J／Shift+Enter 使用原生换行操作，一次按键即将光标移入下一行；序列化忽略空行占位，草稿恢复保留首尾空行。IME、撤销／重做、输入历史、失败恢复与 pane 重建保持原有交互。

对话主输入框在粘贴文本或使用 Ctrl+J／Shift+Enter 换行后，使光标所在行立即完整可见，包括刚插入的空行。光标已可见时保持视口，正文中间的编辑只滚动到光标，消息列表保留阅读位置。富文本输入框读取原生选区的排版位置，纯文本输入框按实际宽度测量光标所在行。长草稿末尾及中间编辑的回归见 [conversation-input-editing.spec.ts](../../../../tests/e2e/conversation-input-editing.spec.ts)。

文件导入开始时保存原生 live Range，拖入使用鼠标落点，粘贴／文件选择使用当前选区；导入期间移动光标不会改变目标，在目标前继续输入会让目标随正文移动。多文件按选择顺序批量插入，一次撤销即可移除整批；部分导入失败仍插入已成功文件并显示错误。原编辑器已卸载时不向另一个输入框写入。标签最大宽度 240px，并受输入区宽度约束；长名称省略，完整路径保留在悬停提示，缩略图与移除按钮不被名称挤出。短标签与文字同行，空间不足时自然换行。

多行正文插入引用时，`ConversationInput` 将完整行结构作为一次原生 `insertHTML` 编辑写入，再按序列化偏移恢复光标，避免 Chromium 在段落边界把不可编辑标签移到行外。行首、行尾、空行及 pane 恢复后均沿用鼠标落点；撤销／重做仍由浏览器管理，发送保持原换行。代价是多行引用插入会重建编辑区的行节点，待导入附件的 live Range 因此按本次编辑的偏移重新锚定；普通文字输入及单行插入继续沿用局部编辑。此规则不改变目录引用与外部附件的类型处理。

附件导入、大小及数量校验错误复用 SuperAgent 的 `ChatErrorCard`，统一主题边框、正文与操作按钮。附件错误可手动关闭，关闭后保留草稿并聚焦输入框；下一次导入或成功添加引用清除旧错误，批量导入部分成功时仍保留本次失败提示。三主题窄窗及 SuperAgent 重试由 `conversation-context.spec.ts`、`janus-chat-theme.spec.ts` 验证；多行落点、原生撤销／重做、恢复后发送及导入期间继续编辑由 `conversation-inline-reference.spec.ts` 验证，输入换行与历史边界由 `conversation-input-editing.spec.ts` 验证。浏览器夹具未覆盖操作系统原生拖拽。

待发送与原生历史消息通过 `ConversationPrompt` 把 `file/directory/image/diff: JSON引号绝对路径` 显示为正文内文件名标签，原始消息及复制／编辑操作仍使用完整文本；相对路径示例保持原文。历史没有编辑器引用身份，因此这是路径语法投影：用户手写同样的绝对路径语法也会显示为标签，不能据此判断供应商是否读过文件。历史标签提供完整路径提示，不承担编辑器图片预览操作。

助手回复中的 `:codex-file-citation{path="..." purpose="source"}` 在共享 `MarkdownContent` 展示前转换为文件名链接，完整路径保留为悬停提示；文件链接使用轻边框、单行截断，点击沿用既有 `conversationLink`／`openEditor`，打开失败在链接旁显示错误。来源标记不代表文件已经读取、修改或验证；未提供行号时不补造位置。原始消息、流式事件和复制结果保持原文，不更改提供方协议或历史存储。

对话中的 `visualize` 标记显示为「打开预览」链接，可带设计标题。点击后由现有文件窗口打开对应的 HTML。流式标记收齐后才显示链接，历史消息使用同一规则。代码示例和格式错误的标记保留原文。

转换器只对包含 `:codex` 的回复额外解析一次 Markdown，以原始源码偏移跳过代码块、行内代码、已有链接、图片、定义和 HTML，再把完整标记转换为经过转义的 Markdown 链接；这样路径中的 Markdown 符号、空格及 `#/?` 不会改变打开目标。不支持的协议、缺失路径或畸形属性保留原文；相对路径沿用当前工作目录解析。流式输出暂时隐藏末尾未完成标记，完成后转成链接；回复结束仍不完整时恢复原文，避免永久丢失输出。额外解析只用于带标记的回复，长回复若出现渲染性能问题再考虑专用 Markdown 语法扩展。

助手文件引用验证（2026-11-05）：新增 `conversation-file-citations.spec.ts` 三项用例修复前均失败，修复后与 `codex-conversation.spec.ts` 共 21 项通过，文件链接样式调整后专项三项再次通过；覆盖用户提供的五个引用、逐项打开原路径、流式分段、代码示例保留、未完成回复和打开错误。`vitest run tests/unit/conversation-citations.test.ts tests/unit/conversation-link.test.ts` 11 项通过，覆盖 Windows／POSIX／UNC／相对路径、路径转义及畸形标记；类型检查与三个变更 TypeScript 组件／模块 ESLint 通过。主 Agent 查看 `artifacts/conversation-citations/file-sources-narrow.png`；这是当前 JanusX 工作区的浏览器夹具及主 Agent 自检，未运行真实供应商会话或验证另一个 worktree 的已安装应用。

内嵌引用优化验证（2026-11-05）：`conversation-inline-reference.spec.ts` 新增用例先复现导入期间移动光标导致附件落到末尾，以及长名称占满窄窗的问题，修复后通过。Playwright 分两轮运行 inline-reference、attachment-preview、attachment-recovery、composer-layout、input-editing、input-history、context 七个文件，共 30 个不同用例通过；覆盖拖入／粘贴／文件选择期间继续输入、目标前编辑、多文件顺序与批量撤销、发送后的标签和转义路径、窄窗、图片预览及失败恢复。`vitest run tests/unit/conversation-context.test.ts tests/unit/conversation-outbox.test.ts` 14 项通过；类型检查及四个变更组件 ESLint 通过。主 Agent 查看 `artifacts/conversation-inline-reference/{inline-composer,inline-message,compact-narrow}.png`。这是浏览器夹具及主 Agent 自检，未验证真实桌面文件拖拽或供应商读取附件。

占位提示按整个编辑器序列化后的内容是否为空判断，包含文字、引用和输入法尚未提交的组合文本；键入、删除、撤销与草稿恢复同步更新显示。CSS 的 `:only-child` 只统计元素节点，文字后仅剩一个换行元素时仍会命中，因此不再按这一 DOM 形状判空。编辑器仅剩浏览器维持光标的空占位时显示提示；实际换行和空格继续作为草稿内容保留。

普通对话与 SuperAgent 共用的占位提示以绝对定位显示在编辑区起点，沿用输入文字的字号与行高，并随编辑区宽度换行。清空时，Chromium 留下的 `<br>` 仍位于实际首行，光标由浏览器在该处绘制。窄编辑区回归比较清空前、清空后和重新键入的光标高度。

占位提示回归（2026-11-04）：新增多行粘贴后逐字删除用例在修复前复现误显示。`npx playwright test tests/e2e/conversation-input-editing.spec.ts tests/e2e/conversation-input-history.spec.ts tests/e2e/conversation-inline-reference.spec.ts tests/e2e/codex-conversation.spec.ts --project=island --workers=1 --timeout=30000` 共 28 项通过，覆盖键入／粘贴、删空第二行、清空、撤销、重建、发送及组合输入期间的提示；日志位于 `artifacts/release-11-4/placeholder-verified.log`。类型、组件 ESLint 与 Notes 检查通过；组合输入仍使用合成事件，不替代真实系统输入法验收。

验证（2026-11-03）：17 项上下文、队列及输入历史单元测试通过；3 项内联编辑专项浏览器测试覆盖落点、退格／按钮删除与撤销、重排、重挂载、纯文本粘贴、合成输入事件和图片原生发送。既有附件预览／缺失图片、失败恢复、命令、历史编辑、启动、设置、输入历史及窄窗布局相关回归通过，类型检查与变更组件 ESLint 通过。截图见 artifacts/conversation-inline-reference/editor.png。浏览器夹具不代表真实供应商对引用内容的理解效果；真实中文输入法仍需用户实际使用确认。

输入区默认使用原生输入行为，Enter 和发送按钮不再固定指定 queue。Codex、Claude、OpenCode 在工作中直接提交给原生接口，无须等当前轮结束；未声明 liveInput 的 Pi、DSH 仍等空闲后派发。输入区统一不显示排队／纠偏选择器，审批、必答问题、设置更新及在途提交仍暂停派发；原生接收后的消费时机由各引擎决定。协议保留显式 queue／steer，并拒绝过期纠偏及排队消息撞上新轮次的竞态。未发送消息可编辑或删除；结果未知的发送不自动重试，恢复草稿前应核查原生历史。

每轮文件变更卡片提供文件反馈、补丁行反馈及鼠标划选反馈。点击只将文件、历史轮次和差异加入输入区，不覆盖草稿或直接执行修改；单次选区上限 8000 字符。补丁行号是补丁内位置，不是当前源码行号。对话目录与当前项目根目录一致时，卡片提供现有 Git 面板入口，继续使用其暂存、撤销和提交操作；worktree 或其他目录不误跳到项目根目录。历史补丁不作为当前 Git diff，也不直接用于撤销。实现入口为 AgentComposer、ConversationContext、ConversationFileChanges、conversation-outbox 与 conversation-context。

验证：`vitest run` 针对 conversation-context、conversation-outbox、codex-conversation、native-conversation、claude-conversation 和 conversation-file-changes 共 47 项单元测试通过。Playwright 的 codex-conversation、conversation-context、conversation-file-changes 和 conversation-attachment-recovery 共 42 个不同用例经分轮复验通过，覆盖截图粘贴、拖入引用、附件失败恢复、排队/纠偏、历史差异反馈、Git 入口目录匹配及窄屏。冷启动首轮加载超时及旧控件定位/发送语义断言已单独复验。类型检查、改动组件 ESLint 与双语键校验通过。2026-11-02 附件控件重排后，conversation-composer-layout、conversation-context、conversation-attachment-recovery 共 7 个不同浏览器用例分轮通过，包含 380px 底部对齐、弹出菜单不改变输入框位置、文件选择、引用焦点、粘贴／拖拽恢复及 Claude／OpenCode 工作中立即入队。布局用例首轮点击输入框中心被弹层遮挡，修正为点击弹层外的输入区域后通过；主 Agent 查看了窄窗截图 artifacts/conversation-composer/context-menu-narrow.png。类型检查与组件 ESLint 通过。以上为协议和浏览器夹具证据，未验证真实供应商模型读取附件或采纳纠偏的效果。

## 输出流呈现落地（2026-11-13）

普通模式沿用真实 conversationOutputGroups 分组，过程默认折叠；摘要分两行显示最近／仍在执行的命令、状态、操作数量和已有耗时。展开后的工具使用紧凑行，当前执行以整行中性底色与字重区分；不使用左侧强调边缘。窄 pane 保留命令预览，原始输出、错误及完整 diff 继续按需展开。

Codex 浏览器工具结束后，独立的 commentary 消息可能携带 `::browser-complete{title="…"}`。实时输出和分页历史将完整标记显示为带浏览器图标的标题，流式片段等消息完成再呈现。原生工具详情仍可展开。最终答复、代码示例和格式无效的标记沿用正文渲染。实现见[浏览器完成提示](../../../../src/renderer/src/components/chat/ConversationBrowserCompletion.tsx)，回归见[输出流测试](../../../../tests/e2e/output-stream-style.spec.ts)。

计划按 turnId 放在对应轮次末尾，与该轮修改文件同属附件区；尚未加载对应轮次的计划仍保留独立入口，不丢弃记录。只有活动轮次的最新计划在输入框上方；轮次结束后移入该轮附件区，默认保留一份最终计划。只有当前、连接可用且真实运行的步骤才高亮；历史计划不冒充正在执行。实质改动前的计划收进默认折叠的“计划调整”，计数表示调整次数；纯进度快照不进入此列表，也不显示 v1／v2／v3。计划和调整记录的手动折叠选择随历史行缓存。文件条目显示文件名、完整路径和已知增删数，保留逐文件展开、打开、反馈和 Git 检查；无可信计数时继续不显示计数。

输出流定向验证：35项浏览器回归、5项真实 SuperAgent 组件浏览器场景和11项单测通过。覆盖过程默认收起、最近命令、手动开合、流式归档、失败／未知／截断状态、计划版本与中断保留、文件打开及 diff、文本选择复制、向上阅读、并行分支与 Worker 关联高亮；深色／纯白／石板色及390px窄窗截图已检查。严格类型、定向 lint、生产构建与 Notes 检查通过，Notes 保留17条既有外部引用诊断。证据为 artifacts/output-stream-20261113/；只更新当前 checkout，未覆盖安装版或执行真实模型／Worker CLI 验收。

## 计划进度快照与调整记录合并（2026-11-14）

用户指出 v1／v2／v3 实际只是同一计划的阶段更新，历史过多。`src/shared/conversation-plans.ts` 在展示层按 turnId 合并相邻的同内容、同顺序步骤，取每组最后一份快照；说明或完成状态变化更新原位，改变步骤、清空和恢复旧结构保留为真实调整。不同 turn 即使步骤完全相同也不合并。原生快照、版本号及现有保留上限保持原机制，不改事件接收或持久恢复契约。

AgentSessionPane 先投影计划再分配活动轮次与历史；ConversationPlanHistory 展示结束轮次的最终计划，并将此前实质调整折叠。失败、中断、未完成和同步失败提示保留，历史步骤没有运行旋转或当前高亮。无对应已加载消息的计划按 turn 分开保存展示，避免将不同轮次混在同一版本列表。

Main 执行 `npx vitest run --project=unit tests/unit/conversation-plans.test.ts --maxWorkers=1`，5 项通过，覆盖 50 次状态更新合并、步骤内容／数量／顺序变化、结果和 stale 保留、跨 turn 隔离以及清空／恢复。`npx playwright test tests/e2e/conversation-native-plans.spec.ts tests/e2e/output-stream-style.spec.ts --project=island --workers=1`，5 项通过，覆盖当前计划开合、完成归档、异常进度、实质调整默认折叠及历史手动状态。深／浅／石板和窄窗截图沿用输出流场景；已查看 `artifacts/plan-history/final-plan.png`，最终计划与一次折叠调整分开展示，无进度版本堆叠。

严格未使用类型检查、三个修改源码文件的 ESLint、双语检查及 npm run build:check 通过，构建输出为 artifacts/build-check。Notes 检查为 346 篇、0 errors、17 条既有外链诊断。浏览器日志、构建与最终检查记录归 `artifacts/plan-history/verification.json`。本轮仅改变展示投影及交互，没有重新执行用户任务、修改原生计划账本或替换运行中的安装版；未执行真实 CLI、云模型端到端或完整 verify。

## 计划调整入口移除与修改文件列表限高（2026-11-15）

用户反馈“执行计划”与“计划调整”两个概念难以区分。输出流不再展示“计划调整”：每个轮次只显示一份计划，步骤被改写时原位替换，结束轮次保留最终计划。此前两节关于折叠调整记录、调整次数计数和“调整前计划”的描述由本节取代。被替换的版本仍在原生快照中，`compactConversationPlans` 的合并规则和单测不变；文案键 planChanges、planPrevious 及未使用的 planHistory 已删除。历史计划的折叠状态键改为按轮次固定，不再随版本变化。

“本轮修改文件”展开后的内容放入 turnFilesBody 滚动容器，最高 min(360px, 45vh)，超出部分在容器内滚动，摘要行保持可见。计划正文原有 min(220px, 28vh) 上限不变。

验证：`npx playwright test tests/e2e/conversation-native-plans.spec.ts tests/e2e/output-stream-style.spec.ts tests/e2e/conversation-file-changes.spec.ts tests/e2e/conversation-context.spec.ts tests/e2e/conversation-virtual-history.spec.ts --project=island --workers=1` 15 项通过，覆盖计划改写后仍只有一份、无调整入口、跨轮各留一份，以及文件列表容器的滚动与高度上限。conversation-plans 单测 5 项、严格未使用类型检查、两个组件的 ESLint 和双语检查通过。验证使用 worktree 和浏览器夹具，未运行完整 verify、真实 CLI 或安装版。

### 轮次附件的显示与历史恢复

执行计划和“本轮修改文件”都归属于原生 turnId。活动阶段的步骤更新在同一张计划卡内完成，计划文档和结构化步骤共用一个入口，只有最后一版计划文档进入该轮附件。

每轮回复底部用一行摘要显示已修改文件数量与可确认的增删行数。鼠标悬停或键盘聚焦时，浮层按回执顺序最多预览两个文件。每个文件独占一行，显示类型图标、文件名和可确认的增删行数。目录在文件名下方单行显示，过长时保留末段。超出两个时，底部提示其余文件数量。点击「查看改动」或按 Enter，面板从右侧滑入并淡入。开启系统「减少动态效果」时立即显示。文件按回执顺序排列，首次打开时全部收起。点击文件名或按 Enter 才展示该文件的红绿差异行或补丁缺失提示。各文件独立开合，同一轮重新打开面板时保留手动选择。面板独立滚动，窄窗覆盖阅读区，输入框仍可用。实时对话和分页历史共用这一交互，后续轮次开始时仍可查看此前的修改。

Codex 桌面适配器在原生计划修订缓冲区更新时，按线程保留各轮最后确认的计划。恢复会话时，从原生绑定并通过会话 ID 校验的本地 rollout 读取成功的 update_plan 回执，只投影对应轮次。读取沿用 64 MiB 的有界 JSONL 读取和最近 500 条轮次计划上限。分页历史把计划和原生 fileChange 编辑回执一同汇总到对应轮次下方。分页或记录截断可能使文件汇总不完整，界面会标记该状态。工作区当前 Git 变更不作为历史回执。

本机 Codex 0.169.0 使用临时线程和本地模拟模型完成两轮，验证了原生会话恢复、计划回执及不同轮次的文件回执。轮次计划、输出、文件与 Codex 适配器共 49 项单测通过。计划、文件、分页和虚拟滚动共 14 项 Playwright 用例通过。严格类型检查和定向 ESLint 通过。 授权云端执行与既有安装包覆盖未参与本次验证。

## 工具调用三处视觉对齐（2026-11-13）

普通对话现在通过 ConversationToolCall 将真实 ConversationItem 传给共享 ToolDisclosure；SuperAgent 的 ToolCallCard 使用同一组件。之前仅统一折叠和中性色，仍保留两套工具 DOM 的实现已替换。动作图标、动作词、等宽目标、状态／已有耗时与右侧箭头按确认的 HTML 排布；展开输出使用同一边框、间距与滚动高度。文件打开、逐行 diff、截断提示和历史手动开合仍由原生适配层提供。

本轮验证：34 项浏览器交互回归、5 项真实 SuperAgent 组件场景、11 项工具／呈现单测及 1 项 HTML 对照测试通过。对照测试读取确认的 HTML 并比较两种生产适配器的运行／完成行内边距、32px 行高、8px 间距、图标、右侧箭头和输出框指标；深色、纯白、石板色及390px窄窗截图存于 artifacts/tool-presentation-unification-20261113/。严格类型、定向 ESLint、国际化、构建和 Notes 检查通过；Notes 保留17条既有外部引用诊断。验证为当前 checkout 和浏览器夹具，未替换安装版。

2026-11-17 本地合并远端 dev 后，对话实现遵循引擎转导出入口。轮次计时改动保留在固定引擎包 405793a932a05e89，三份产物的补丁记录于 vendor/janus-agent/conversation-turn-timing.patch，归档和安装内容由 prepackage 校验 SHA256。此记录对应本地分发包补丁，agentX 源码尚未回写。

## 原生指令执行与会话切换

受管本地 Claude、Codex、OpenCode、Pi、DSH 共用指令执行入口。已适配的结构化命令保持原生接口调用；需要 TUI 的命令通过所属 PTY 执行，自动切换终端并保留参数，不再要求用户重新输入。目录外的明确斜杠指令提供同一入口，不作为普通聊天消息送给模型。普通绝对路径继续按文本处理。应用的模型／强度选择和 Codex 新建会话入口保留；`/help` 交给原生帮助，OpenCode 的 `/terminal` 保留原生命令语义。

| 引擎 | 本轮接入与会话同步 |
| --- | --- |
| Claude Code | 会话内的 `/clear` 和别名 `/new` 均由当前 worker 执行原生 `/clear`。即使在命令目录加载前提交，也等待原生会话 ID 变更，在同一标签清空消息并继续对话。桥在交换事件前读取实际 ID，通过已认证的会话切换请求更新绑定。 |
| Codex 0.166.0 | 既有结构化 skill、设置和 `/new` 保持；其他原生命令走终端。`/new` 等待原生 thread 创建，`/status` 的终端输出与当前 thread 一致 |
| OpenCode 2.2.5 | API command/skill 保持结构化执行；TUI 指令交给终端。`/new` 与 `/clear` 先进入原生首页，首条原生消息才创建新 session；此期间禁止对话回到旧会话，成功 create/view 并读回后恢复 |
| Pi 0.85.1 | 合并安装包 BUILTIN_SLASH_COMMANDS 与运行中扩展／skill／模板目录；内置命令交给 TUI。终端新会话允许新扩展实例握手，旧实例退休后拒绝回流，待确认调用不重放 |
| DSH / dsh-tui 0.12.0 | 合并原生 LOCAL_COMMANDS 与运行中 command registry，交给 TUI。新根 Agent 可能先创建、旧根后释放；旧根释放后只绑定唯一存活根，多个候选时保留终端处理，不猜前台身份 |

macOS 上，Claude 重置对话 ID 后，daemon 仍以启动时的会话 ID 登记同一个 worker。发送消息时用启动时核验的 ID 和 PID 查找控制连接，展示和历史使用新的对话 ID。重置后的首轮先发布用户消息，再等待推理设置读取结束，以保持问答顺序。使用 Claude Code 2.1.332 和本地模型夹具验证了连续执行两个命令、每次重置后立即收发，以及模型收到的上下文。[真实 CLI 回归](../../../../tests/unit/claude-macos-dialog-cli.test.ts)

公共提交校验空闲状态、controlEpoch、问题／审批和 commandId。终端路径拒绝换行与控制字符，清除原生未提交输入，再以 bracketed paste 写入完整指令，间隔 150ms 提交回车；操作会替换终端输入框中未发送的草稿。回执 handedOff 只表示已交给终端，不表示原生命令成功或交互完成；异常标为 unknown，不自动重试。新会话重置旧消息、问题、计划和目录版本，旧控制不能继续操作。Claude 无法确认重置时停止对话控制。

选择 TUI 交接是因为各家的登录、帮助、插件和交互命令并不都暴露在服务 API 中。成本是部分指令仍需在终端完成后续交互；原生接口提供同会话调用及结果确认时，可逐项升级为对话内执行。命令是否存在、参数和权限要求以安装的 CLI 为准，不为原生不存在的指令伪造成功。已有会话的完整历史重建、DSH 多根前台切换、远端与其他版本未在本轮验收。安装包目录模块为可选发现能力，布局变化不会使整个扩展启动失败。

验证使用 Windows 实际安装 CLI 和隔离配置／localhost 模型：Claude `/clear` 后继续问答与终端模型指令；Codex `/new`、`/status`；OpenCode 自定义 command/skill、新建首页到新会话后继续对话；Pi 扩展命令／问答与 `/new`；DSH 问答与 `/new`。复现文件为 `tests/unit/{claude,codex,opencode,pi,dsh}-conversation-cli.test.ts`，需设置对应 JANUSX_TEST_*_BIN；未设置时跳过，不能作为真实 CLI 通过证据。原生规范见 [Claude Mods API](https://code.claude.com/docs/en/mods-api-reference) 与 [OpenCode TUI](https://docs.opencode.ai/docs/tui/)。

本轮验收：9 个相关单元文件 95 项通过；命令、设置和输入历史浏览器用例共 25 项分轮通过；上述 5 个真实 CLI 文件中 6 个代表性集成用例通过。Claude 完整流程 86.8 秒通过，额外覆盖终端模型指令、审批、原生 Esc、Bash 停止和 worker 隔离；其既有连续输入测试改为等待目标回复完成，避免把上一轮结束误当作后续投影已就绪。类型检查、相关 ESLint、双语键检查、diff 空白检查通过；Notes 校验 324 篇、0 errors、17 条既有外部链接诊断。主 Agent 自检，没有独立子 Agent 审阅。未逐条执行登录／登出、删除或发布类命令，不宣称所有参数、账户服务、CLI 版本均已验收。

## 对话内审批、选项和文字回答

普通终端与 SuperAgent 共用 `ConversationApprovalChoices`。SuperAgent 当前仅托管 Claude Code 与 Codex，审批和启动确认使用实际执行引擎名称。Claude 的 PermissionRequest 可省略选项，缺省时只展示“拒绝”和“允许一次”。显式返回的选项列表优先，包括空列表。Codex 的本轮权限与单次命令批准分别标注。Antigravity 的 optionId 是原生标识，保留原文标签。OpenCode、Pi、DSH 的请求通过原生问答回传，不补通用批准按钮。环境操作、提交与发布仍各自核对请求身份。

Claude 的 AskUserQuestion 只允许当前会话与回合中唯一匹配的原始问题和人工答案通过权限回调。工具失败时，已提交的回答保留为未确认，拒绝重复提交。收到原生结束、撤销或回合结束后清理请求，已撤销回答不能用于后到的回调。

选项题的“其他”自定义回答与SuperAgent共用QuestionAnswerInput，字号和行高与主输入框共用conversation-input-font-size／line-height变量，当前13px／1.85。Enter提交当前问题答案，Shift+Enter／Ctrl+J换行，Ctrl／Cmd+Enter继续兼容提交；组词、keyCode229及重复按键不误提交，不添加多余换行。文本输入事件由问题控件自己处理，保留主输入草稿；一批问题仍需完整有效才提交。单选题输入自定义内容继续清除预设选项，多选题仍可组合选项与文字，密码继续遮罩，原生单行字段保留类型。聚焦反馈沿用上文共享的淡色变量。

2026-11-14字体验证与Enter修复：普通问答10项、单行Enter及输入区相关8项、SuperAgent问答1项，共19项浏览器回归分批通过。覆盖三主题字号／行高相等、多行原文、Enter／换行、IME、延后再答、拒绝后重试、重复提交保护、独立主草稿与窄窗。生成HTML另在三主题下确认13px／24.05px和Enter提交，页面错误为0。严格未使用类型检查、定向ESLint及应用构建通过；ESLint保留JanusChat原有4条中文硬编码警告。日志、截图与html-results.json位于artifacts/question-answer-input。真实供应商输入法环境和运行中安装版未在本轮替换或验收。

对话模式用独立请求卡片承载确认、单选、多选和 Type something 文字输入；一批问题完整提交，保留原生问题与选项身份。答案直接回应当前原生请求，不作为下一条聊天消息、不进入普通输入历史或待发队列。原生 CLI 仍可把已提交答案写入自己的工具结果与会话记录。底部草稿独立保留，阻塞问题未处理时暂停聊天发送与队列派发；不预选授权、不自动提交。

| 引擎 | 当前对话内处理范围 | 原生答复路径 |
| --- | --- | --- |
| Codex | 命令／文件审批的允许一次、会话允许、拒绝、拒绝并停止；原生提议的命令／网络持久规则；request_user_input 多题、单选、Other、无选项文字及密码遮罩 | JSON-RPC request ID；文字按原生 user_note 前缀编码 |
| Claude | Bash、Read、Write、Edit、WebSearch、WebFetch 的允许一次或拒绝；AskUserQuestion 多题、单选、多选及自定义文字 | PermissionRequest HTTP 决策和 Mods API 长轮询。审批优先使用原生工具 ID，并核对命令、路径、搜索词或 URL；缺少 ID 时要求当前回合只有一个匹配的活跃调用 |
| OpenCode | 权限 once／always／reject；简单字符串、单选、多选、自定义文字、布尔和数值表单 | 原生 session permission/form reply；表单取消使用 DELETE，选项值与标签分开保存 |
| Pi | 扩展 UI confirm、select、input、editor | 原 ExtensionUIContext 回调的布尔值、选项文字、输入文字或取消值 |
| DSH | 当前根 Agent 的 approval/request 和无计时 user-questions/request；多选可附加自定义文字 | 原生 approval 结果词汇及结构化 selected/custom 答案 |
| Antigravity | ACP 提供的原生审批选项和单题提问；多题及原生终端提示由 TUI 处理 | ACP 请求 ID 与 optionId；会话与终端切换遵守原生空闲边界 |

公共 ConversationQuestions 管理请求版本和 pending／submitting／unknown 状态。主进程在消费回调前校验问题集合、选项、单多选约束、必填与原生表单范围；旧版本、已处理请求和重复点击均拒绝。原生解决通知、工具完成、会话切换会清除对应请求；传输失败按确认未知处理，禁用再次回答并保留终端核查入口，不自动重试。提交期间禁止模式切换。界面使用原生 radio／checkbox、中文输入法组合态保护及独立取消按钮，授权范围可换行，适配深浅主题与窄 pane。

Claude／Pi／DSH 的新请求按已同步的显示模式选择一个回答方；切回终端或桥失联会把尚未回答的请求交给原生 UI，避免两个未能取消的原生对话框同时消费答案。已经在终端打开的这些原生弹窗仍在终端完成。Codex／OpenCode 使用可同步的原生请求身份，切换后继续以原生待处理状态为准。

Claude 的计划模式确认、持久授权和无法唯一归属的交互保留在终端。识别到工具的交接提示只随所属调用结算，在活动回合内仍无法识别工具的审批随回合结算。切换到原生终端会撤下会话中的待处理审批，原生工具完成、失败或当前回合结束均可清除关联状态。HTTP 回调早于 Mods 事件时短暂等待工具记录。回合间收到的回调须匹配新观察到的调用，并排除与上一回合调用的歧义。问答的原生放行仍要求问题和答案与唯一待答回执都相符。

Pi custom UI、DSH 带 claim 或超时续答的 timed questions、OpenCode 条件、隐藏、外部及带 pattern 或 format 的表单和 Codex 未识别的原生请求也由终端处理。OpenCode 通过原生待处理列表收敛提示，DSH 绑定新根 Agent 时同步原生对话等待状态。普通 shell 与未接入的 CLI 使用自己的终端交互。

协议依据为本机 Codex generate-json-schema、OpenCode /openapi.json、Pi／DSH 已安装扩展类型和原生协议文档。Claude 的 PermissionRequest 可能省略工具 ID，permission_suggestions 也只是授权建议。会话提供逐次决策，持久授权沿用原生菜单。问答按结构比较问题与答案，兼容原生回调调整 JSON 键顺序。[Claude Hook 参考](https://code.claude.com/docs/en/hooks#permissionrequest) · [Codex 原生回答编码](https://github.com/openai/codex/blob/main/codex-rs/app-server-test-client/src/request_user_input.rs)

2026-12-06 在 macOS Claude Code 2.1.336 上使用隔离配置和本地模型夹具实测。两条并发 WebSearch 分别在会话中拒绝，随后将 Write 审批交给原生终端，按 Enter 确认后同一会话恢复并拒绝旧卡片操作。六引擎浏览器夹具覆盖窄窗、空会话、有历史记录和草稿保留。[Claude 实机测试](../../../../tests/unit/claude-macos-dialog-cli.test.ts) · [界面回归](../../../../tests/e2e/conversation-notices.spec.ts)

验证（2026-11-03）：11 个相关单测文件共 89 项通过，覆盖校验、过期、重复、未知回执、桥模式交接、队列门禁及既有编辑／命令控制。tests/unit/{codex,claude,opencode,pi,dsh}-conversation-cli.test.ts 中本次问答用例均以已安装 Windows CLI、隔离配置与本地模型／服务跑通：实际工具结果包含所选标签和中文文字；Claude 无需附加终端即可恢复工具，OpenCode 表单保存并清除待处理，Pi 返回原 UI 回调值，DSH 原生审批与问答结果一致。Codex 测试仅在隔离配置开启 default_mode_request_user_input，产品不替用户开启该实验功能。

浏览器测试 conversation-questions、codex-conversation、conversation-work-disclosure 共 24 个不同用例通过；包含批量回答、IME、取消／过期、模式切换保留输入、普通草稿不变、多种授权范围与窄窗换行。已查看 artifacts/conversation-interactions/questions-{dark,light}.png，提交按钮与底部输入区不重叠。复现入口为 npx vitest run 加上述测试文件、按引擎设置 JANUSX_TEST_*_BIN；界面使用 JANUS_E2E_PORT 指定独立端口后运行 npx playwright test tests/e2e/conversation-questions.spec.ts tests/e2e/codex-conversation.spec.ts tests/e2e/conversation-work-disclosure.spec.ts --project=island --workers=1 --timeout=60000。本轮未覆盖真实供应商账户、跨平台、任意上游版本或长时间故障恢复。

静态验证：本次生产文件定向 ESLint、i18n 检查与 Notes 校验通过。以 e7108583 加本次改动建立临时检出，npm run typecheck:strict-unused 和 npm run build:app 均通过；验证隔离于工作区同时进行的文件树、Git 与切换界面改动。构建仍有既有 theme 模块同时静态／动态导入提示，Notes 校验保留 17 项既有外部链接诊断、无错误。

### 长时间等待与原生提交确认

Claude Code 2.1.318 的旧实现已实测复现：问题出现后等待 12 秒再提交，触发 `HooksError: janusx-conversation: next() after it settled`；原生仍在等待，而卡片已清除、终端提示也被错误复位。原因是 tool.call 内等待本地 Promise 消耗 Hook 的 10 秒执行预算。该证据不证明问题由 2.1.318 首次引入。

当前 Claude 通过 `$.http.fetch` 调用会话私有、token 校验的 `/question-wait`；每 20 秒续期，单次低于原生 HTTP 的 30 秒限制。人工等待没有闲置超时。依据官方 [Mods 等待规则](https://code.claude.com/docs/en/plugins/mods/events.md#hold-a-tool-call-until-the-user-decides)与[限制](https://code.claude.com/docs/en/plugins/mods/reference.md#limits)，Mods API 内等待不计入 Hook 自身预算，本地 Promise 和 clock.sleep 则计入。控制回执唤醒长轮询；已经消费的答案在等待连接失败时仍继续处理一次。next.signal 取消后不再调用失效 next；失联或切回终端时撤销对话卡并交还原生。原生错误保留终端入口，不伪造工具结果。

公共层区分原生接口回调确认与异步事件确认。Claude 等待 tool.complete，Codex 等待 serverRequest/resolved，Pi／DSH 等待原生问答路由的 question-resolved；OpenCode 仍以原生 HTTP reply 成功作为确认并同步待处理列表。单纯桥 ack／socket.send 不再清卡。事件确认路径在投递后等待 15 秒，缺少确认或提交中断线则保留 unknown、禁止重发并允许切终端；该时限不作用于用户阅读时间。迟到的原生确认仍可清除对应请求。Pi／DSH 保留调用方显式 signal／timeout 语义，DSH timed questions 仍在原生处理。

验证（2026-11-04）：五引擎已安装 Windows CLI、隔离配置和 localhost fixture 的问答用例通过。Claude 等待 25 秒跨过一次续期后正确收到单选、多选、中文文字，另验证等待中停止、切回终端与旧卡片拒绝；Codex、OpenCode、Pi、DSH 各等待 12 秒后答复通过。入口为 tests/unit/{claude,codex,opencode,pi,dsh}-conversation-cli.test.ts，使用 JANUSX_TEST_*_BIN，Claude 选择 `answers native questions` 用例。公共及原生路由用假时钟验证 8 小时无操作、确认超时、断线、迟到确认和重复提交；Mods 单测验证 API 续期、取消及等待连接失败时不丢已消费答案。真实数小时闲置、系统休眠恢复、真实供应商与跨平台仍未验收；进程退出或原生请求取消不会被当作可继续的旧问题。

本轮 11 个相关单测文件共 90 项通过；TypeScript（含 strict-unused）、生产文件定向 ESLint 与 Notes 校验通过。Notes 保留 17 项既有外部引用诊断、无错误。验证不包含打包发布；新的会话私有 Mod 随新建终端加载，已运行 worker 不热替换。

## CLI 版本兼容策略

Claude、Codex、OpenCode、Pi 与 DSH 的双模式启动不再以 CLI 或 DSH TUI 包版本号作为准入条件。启动前不运行仅用于门禁的 --version，也不读取 Pi／DSH 包清单做精确版本比较；升级后会直接进入既有后端启动或扩展桥准备流程。已验证版本只描述历史测试环境，不构成产品允许列表。诊断探针中的固定版本条件用于复现已有实验，不参与产品启动。

实际可执行文件解析、平台限制、DSH 的 dsh-tui profile、登录／目录信任、原生服务响应、桥认证、会话身份、事件序号及控制权校验仍保留。移除门禁不代表承诺任意上游版本兼容；协议或扩展 API 变化时按实际启动、握手或请求失败报错，不伪造就绪、不自动重发。这样消除每次 CLI 升级都需改允许列表的维护成本；出现真实接口变化时再适配该接口，而非恢复精确版本锁。

验证（2026-11-02）：conversation-launch-version 新增 6 项行为测试，验证 Codex／OpenCode 直接进入后端启动、Claude 进入实际启动操作、Pi／DSH 无包版本清单时仍可准备桥且保持 starting、DSH 错误 profile 仍拒绝。连同 codex-conversation、claude-conversation、opencode-conversation 与 native-conversation 共 45 项单测通过；类型检查与四个适配器 ESLint 通过。Note 校验 321 篇、0 errors，保留 17 条既有外部链接诊断。启动测试使用子进程替身或本地扩展桥，不调用供应商；该轮未实测 OpenCode 2.2.5，后续真实 CLI 验证及边界见上方原生会话切换小节。

对话首屏空态与助手回复身份复用 TerminalPresetIcon，按会话 engine 显示对应类型图标；快照尚未返回时沿用终端 preset，Codex 深色主题反色以保持可读。

输入框在空态中部与历史底部之间复用同一个表单，首次发送与 /new 清空返回均以 420ms 位移动画衔接，不等待动画再处理命令；减少动画设置下直接切换，隐藏或切换视图时取消动画。

## SuperAgent 的独立受管 Codex 通路

SuperAgent 复用 CodexConversation 的原生事件／请求投影，通过独立 stdio 传输直接拥有 App Server 进程，无需 TUI。工作、执行与环境 lease 归 Agent 模块，原生权限、审批／问答及验证由[Worker 决策](../../agent/superagent/superagent-workers.md)维护。P4 起现有 JanusChat 的正常输入由同一 Janus 分派工作，卡片按可变数量呈现并提供容量、停止和关闭；[分派与调度决策](../../agent/superagent/superagent-scheduling.md)维护队列、输入归属及报告交付。

该通路只允许当前工作 profile 内的原生决定，补充经过持久输入队列，未知请求明确显示阻塞并可停止，不提供终端兜底。原有终端双模式的启动、命令、回答和切换规则继续适用于下文范围，不因复用协议处理而改变。

## Codex 回合内连续输入

JanusX 启动本地 Codex 纯终端和双模式 App Server 时传入 `-c features.instant_interrupt=false`。双模式运行中的普通输入和异步问答仍通过 `turn/steer` 追加到同一轮。Codex 完成当前模型请求后取出待处理输入，补充消息与工具结果可以一同送入下一次模型请求。用户主动停止仍使用 `turn/interrupt`。系统终端独立启动的 Codex 读取其自身的 `[features].instant_interrupt` 配置。

Codex CLI 0.172.0 的本地 WebSocket 对照实验在 `custom_tool_call` 已执行、来源响应尚未结束时追加两条消息。开启即时打断会发送 `mode=discard_partial_items` 的 `response.interrupt`，续请求仍以 `previous_response_id` 引用该响应。夹具模拟服务端丢弃调用时，5 次均返回 400。关闭即时打断后，5 次均按序处理两条补充并完成下一轮。对实际故障会话的隔离副本执行 `thread/resume` 后，新请求带有原调用与结果，补充输入仅一条，已完成命令的重执行次数为零。[原生回归](../../../../tests/unit/codex-conversation-cli.test.ts)

## Codex 重连提示恢复

2026-11-10 发布集成保留 main 的结构化状态：临时重试写入 `snapshot.retry`，最终失败保存在所属轮次的 `turnError` 条目，宿主断连继续使用 `snapshot.error`。dev 的历史数据库恢复、操作预览与这套状态并存；折叠过程同时排除旧 `error` 和 `turnError`。合并后四组相关单测共 60 项通过。

Codex 通过 `error.willRetry` 标记临时重试。当前线程、当前轮次一旦开始新的推理或模型工具调用，底部立即恢复运行状态。新的回复文字、推理文字增量，以及首次随推理完成事件送达的非空摘要或正文也能清除提示。轮次结束时收起提示，最终失败保存在所属轮次。

JanusX 随固定引擎包分发[重试恢复补丁](../../../../vendor/janus-agent/codex-retry-recovery.patch)。适配器按活动轮次记录原生条目 ID，恢复会话时读入已有条目，显示历史裁剪后仍能识别重放。已启动工具的输出与完成回执、用户手动运行的命令、后台子线程活动及设置更新都保留当前重试提示。[协议回归](../../../../tests/unit/codex-conversation.test.ts)覆盖连续重试、事件重放、线程切换及最终失败。[底部提示回归](../../../../tests/e2e/conversation-notices.spec.ts)使用引擎快照验证正文出现前的状态切换。macOS 上用 Codex CLI 0.172.0 和本地 Responses 服务中断首个响应，分别验证重连后的首个推理、命令启动事件均先于回复正文清除提示。

2026-11-09 两侧使用相同的重试恢复用例。本分支 codex-conversation、codex-retry-recovery、codex-managed-recovery、codex-async-questions 共 41 项通过，Worker 面板另 7 项浏览器测试通过，dev 的 codex-conversation 与 codex-retry-recovery 共 37 项通过。恢复规则同步至 SuperAgent 引擎源及固定制品。两侧类型检查、定向 ESLint、Notes 校验、引擎构建、六包固定制品校验与 SuperAgent build:check 通过。重试验证使用本地协议事件。

## Codex 异步提问

发布集成沿用 main 的原生回复解析与局部问题状态同步。异步卡片可本地取消，取消不发送原生 RPC。回复协议保留包装换行和题目长度限制，回显仍转为可读问答。运行中与空闲时的回答、重复投递和线程隔离由 `tests/unit/conversation-questions.test.ts` 验证。

`request_user_input_async` 通过 `item/completed` 的 `agentMessage.questions` 下发 `title` 与字符串选项；它不是等待答案的 `item/tool/requestUserInput` RPC。此前归一化只保留消息正文，造成选项显示为文字。适配器现在把实时完成消息中的问题投影到公共问答卡，支持单选及自定义文字；问题不阻塞普通输入，也不会随原轮次完成而消失。重复事件不会重新打开已提交的卡片。

答案使用 Codex 原生 `<send_user_message_question_reply>` 格式，包含 `questionItemId`、题目与答案；问题身份为序列化的 `["request_user_input_async", messageId, index]`。运行中通过固定目标的 `turn/steer` 发送，空闲时通过 `turn/start` 发送；失败不自动改用另一通道重发。投递期间串行化输入，成功后清卡；不确定投递保留 unknown 状态并交还终端核查。用户消息回显转换为可读题目和答案，避免显示协议包装。原生依据为本机 0.166.0 生成的 app-server schema，以及官方 [异步回答解析](https://github.com/openai/codex/blob/main/codex-rs/tui/src/async_question_reply.rs) 和 [问题身份](https://github.com/openai/codex/blob/main/codex-rs/tui/src/bottom_pane/async_questions/state.rs)。

恢复线程时只展示历史消息，不把历史问题重新标记为待答：历史消息没有可靠的未回答状态。此修复面向本次连接收到的实时异步提问；不解析普通正文猜测选项，不更改用户全局实验开关。此前 `default_mode_request_user_input` 测试仅覆盖同步问答，不能证明异步链路可用。

验证（2026-11-06）：`codex-async-questions`、`conversation-questions`、`codex-conversation` 单测覆盖实时投影、跨轮回答、回复格式、重复／畸形／外线程事件及投递失败；真实 Windows Codex 0.166.0、隔离配置和 localhost Responses 夹具验证运行中／空闲异步回答及同步问答回归，入口为设置 `JANUSX_TEST_CODEX_BIN` 后运行 `npx vitest run tests/unit/codex-conversation-cli.test.ts -t 'asynchronous|answers native request'`。夹具使用原生模型目录中的模型身份以取得异步工具能力，所有模型请求仍发往本地服务。`conversation-questions.spec.ts` 七项浏览器用例通过，包含运行中可点击、结束后保留、中文答案、保留主输入草稿与窄窗主题回归；未用真实供应商账户或安装包人工验收。

补充检查：相关单测 30 项、真实 CLI 3 项、浏览器 7 项通过；`npm run typecheck`、相关源码 ESLint、`npm run build:check` 与 `npm run check:notes` 通过。Notes 检查仍报告仓库已有的 17 项显式外部链接诊断，0 errors。

## Codex 响应速度

新建 Codex 会话默认使用 Standard。恢复会话时读回原生速度设置。输入框通过闪电入口控制当前会话的后续轮次，Standard 通过 `thread/settings/update` 显式发送 `default`。当前档位由会话响应和 `thread/settings/updated` 确认，原生终端同步更新。切换被拒时保留上次确认的档位并显示原因。

Codex 适配器按会话提供商读取 `model/list`，使用 `serviceTiers`，旧版目录缺少该字段时使用 `additionalSpeedTiers`。适配器通过 `experimentalFeature/list` 按线程读取实际生效的速度开关。旧版以 Fast 开关共同控制加速档位。开关查询失败时沿用目录中的 Fast 能力，Ultrafast 需要可用性确认。账号更新或会话切换会使旧目录失效，迟到结果不能覆盖新目录。切换模型后，按钮使用新模型的有效档位。套餐和工作区授权由 Codex 决定。

当前模型仅有标准档时隐藏闪电。支持 Fast 时可一键切换。支持 Ultrafast 时，闪电打开可用档位菜单，带有当前档位与更高用量提示。选择速度保留草稿。实际服务速度以服务端处理为准。

标准档显示空心闪电，快速档使用主题金色的实心闪电。极速档在实心闪电右下叠一枚半透明空心闪电。速度按钮在悬停、菜单展开和切换等待期间保持透明，金色仅用于闪电图标。等待快速档时图标自下而上填充，一道光沿输入框圆角移动。等待极速档时后层先亮、前层随后亮起，两道光沿边缘反向移动。减少动态效果时显示静态轮廓，右下角不显示切换文案。收起菜单或切换成功都不会占用草稿空间。

请求成功且原生快照确认目标档位后，按钮可立即操作，闪电按档位播放充满、双闪或恢复空心轮廓的动效。快速档和极速档的边缘光沿当前轨迹走完首圈再淡出，即时确认也会扫过输入框四边。若等待期间已走完首圈，边缘光从确认时的位置开始淡出。再次切换档位会替换上一次的动效。若回执先于档位通知，最多再显示三秒等待反馈，随后按当前原生值展示。后续通知仍可同步档位。点击已选档位直接收起菜单，切换失败沿用会话错误提示。回归入口为 `conversation-settings.spec.ts`。

固定引擎的变更记录在 [档位补丁](../../../../vendor/janus-agent/conversation-speed.patch)。本机 Codex 0.169.0 的临时线程已验证启用／禁用 Ultrafast 时的目录筛选和原生确认，未发起付费推理。针对性验证覆盖 37 项单测及 14 项 Playwright 对话设置场景，包含权限刷新、失败保留、键盘操作及草稿。

## Claude 对话启动目录信任

Windows 启动目录统一通过 `realpathSync.native` 还原磁盘上的真实大小写，再交给 Claude 后台启动、模型目录查询、图片路径及信任确认。普通 `realpathSync` 会保留调用方大小写；本机 2.1.319 在全小写的 superAgent 工作目录下成功创建后台进程，却将会话视为未信任并跳过 `janusx-conversation`，最终触发约 20 秒的桥接握手超时；同目录真实大小写约 3 秒即 ready。该规范化不写入原生信任记录，不修改工作区保存路径；真正未信任的目录继续走下述明确确认流程。

大小写回归由 `claude-startup.test.ts` 验证原生启动使用真实目录且配置不变，旧实现已实测失败。`claude-conversation-cli.test.ts` 的 `supplied in lowercase` 和 `confirms workspace trust` 在真实 Windows Claude 2.1.319、隔离配置与假 key 下共两项通过：全小写输入可建立桥接，既有大小写信任键保持各自原值，未发出模型请求。相关 startup、conversation、launch-version 单测共 29 项通过。安装版仍需重新构建才能使用此修复。

Claude 对话优先启动时，原生 `--bg` 返回明确的目录未信任错误后，适配器保持 starting，在现有 ConversationStartupPanel 展示 Claude 标识、解析到磁盘真实位置的完整目录与「信任并继续／取消」。取消暂停启动并保留草稿，可从同一页面继续。确认期间禁止切换显示模式；过期步骤、重复确认与控制权变化不能触发写入。关闭尚未创建 PTY 的会话会唤醒并终止等待，避免挂住创建与清理。

用户明确确认后，claude-trust 仅更新当前目录的原生 `projects[path].hasTrustDialogAccepted`。自定义 CLAUDE_CONFIG_DIR 使用其下 `.claude.json`，默认使用用户主目录的 `.claude.json`；Windows 等价斜杠与大小写键一起更新，其他项目和字段保留。写入前校验 JSON 与对象结构，局部修改、同步冲突检查和临时文件原子替换用于防止损坏或覆盖已检测的并发变更；格式错误保留原文并允许重试。原生 CLI 再次成功启动、桥接 session 与后台任务身份一致后才进入 ready。再次返回未信任则产生新确认步骤；其它失败不自动重发后台启动。

这是针对本机 Claude Code 2.1.318 实测的内部存储适配，没有声称存在公开的 trust RPC。其它 Claude 进程不受 JanusX 写入检查约束，检查与替换之间仍有跨进程竞争窗口；原生配置格式、有效信任策略或并发写入行为变化时应重新验证，优先迁移到官方结构化授权接口。仅接受原生明确报告的当前真实目录，不自动扩大到父目录。登录、API key 确认与其它原生 onboarding 不属于此流程。

验证入口：`npx vitest run tests/unit/claude-startup.test.ts tests/unit/claude-conversation.test.ts tests/unit/codex-startup.test.ts --project=unit` 共 30 项通过；包含确认前不写入、取消／继续、过期与重复控制、损坏配置保留、原生再次拒绝及关闭等待。设置 JANUSX_TEST_CLAUDE_BIN 后，`npx vitest run tests/unit/claude-conversation-cli.test.ts -t 'confirms workspace trust' --project=integration` 在真实 2.1.318、隔离配置和假 API key 下通过，确认到 ready 全程没有 PTY 授权按键和模型请求。`npx playwright test tests/e2e/conversation-startup.spec.ts --project=island --workers=1` 七项通过，包含 Claude 与 Codex 信任卡片、取消继续、草稿和终端隐藏。生产构建后，`npx playwright test tests/e2e/desktop-claude-conversation.spec.ts --config playwright.desktop.config.ts -g 'confirms native folder trust' --workers=1` 一项通过，验证真实 preload／IPC、原生目录确认、取消继续、后台会话启动及首条消息收到 localhost 测试服务回复，全程不切换终端。截图在 `artifacts/claude-startup/`；主 Agent 已查看浏览器与桌面截图。类型检查、相关实现 ESLint、中英文检查和 `npm run build:app` 通过；Note 校验 326 篇、0 errors、17 条既有外部链接诊断。主 Agent 自检，无独立子 Agent 审阅。

## Claude 原生控制、会话设置与历史

可复用的是按引擎能力投影会话的方式。JanusX 需要保留原生 TUI，因此适配器还要处理同一会话的控制权、停止和切换。独立启动的第二个 CLI 无法替代原会话。

### Claude 当前实现

2026-10-31 接入 `src/main/terminal/claude-conversation.ts` 与原始 Mods 源码 `claude-mod.js`。新建本地 Claude 默认使用 AgentSessionPane 和 AgentComposer，以无提示词 `--bg` 创建一个原生 worker，终端通过真实 `attach` 接入，对话显式发送使用认证 daemon `reply(nextTurn:true)`，Mods 提供结构化正文、工具、取消及原生任务停止。启动不触发模型请求，切换不重建 worker。Windows 原生 2.1.316 精确门控；当时仅接入新建会话。现有历史的前台恢复方式见[转录详情与原生恢复](../../sessions/records/session-resume-detail.md)。第一次使用的原生登录与目录信任仍需先完成，可在普通 Shell 中运行 Claude 初始化；产品不代替用户确认信任。

主进程按 terminalId、原生 sessionId、daemon job/PID 和每会话随机 token 绑定事件流。插件与附加 settings 位于 userData 下的临时会话目录，保留既有启动 Hook，并将身份环境与 HTTP PermissionRequest Hook 注入当前 worker；不改用户全局 settings 或插件安装。关闭只执行自有 job 的 `claude stop <id>`，不停止共享 daemon；启动中关闭会等待在途 dispatch 后再清理。原生停止失败会报告未关闭并保留资产，不声称后台任务已退出。

历史恢复需要独立设计。`session.messages()` 最多返回最近 4096 行，缺少稳定消息 ID；`session.turns()` 是计数，不是逐轮账本。Mods turnId 与经典 MessageDisplay 的 turnId 不可直接等同，不能按正文相同去重。建议主进程保留带启动代次、seq、turnId、step 和 tool_use_id 的事件日志，在原生 JSONL 有可验证身份时做显式映射。断线、进程重启、compaction 与完整行游标都需验收；现有 `transcript-kernel.ts` 的正文搜索职责保持，不充当完整工具时间线。

产品 Bridge 在取消 Hook 之外定时发送有序批次，按 seq 确认与去重；传输失败只重发事件，不重发模型请求。缓冲上限 4000 事件／约 200 万字符，溢出、序号缺口或会话变更即关闭对话控制并提示使用终端。短暂失联可恢复同一事件流，进程重启与持久重放未实现。发送按 commandId 去重，除 daemon ack 外必须观察到新原生 turn；未知送达锁住再次发送，保留终端核查入口。显示最多 500 项，单项文本约 32000 字符；尚无长会话性能验收。

HTTP 审批与原生交接按[对话内审批选项和文字回答](#对话内审批选项和文字回答)执行。模型与强度已接入公共选择器和 `/model`、`/effort` 预览，修改当前会话后续主对话请求。其他未适配指令提示去终端。设置只在空闲时提交并等待原生事件确认。提交期间暂停新发送及终端输入，失败保留原选择，超时标记结果未知并关闭对话控制。

#### Claude 执行过程摘要与阶段回复

各 CLI 引擎共用折叠行内的工具及目标摘要，例如 `Read · src/main.ts`、`Bash · npm test`。命令优先于描述，路径及搜索词按明确字段选取，压缩空白并限制为 240 字符，独立于持续增长的工具输出；不复制完整参数或子代理 prompt。Codex 和 OpenCode 从原生结构化字段投影；Pi、DSH 从工具开始记录的名称与参数提取允许的目标字段，结果覆盖正文时保留原摘要。旧记录可回退到命令首行或文件路径。优先显示组内仍运行的最近操作，并从本地接收时间计时；全部结束后保留最后一项摘要，撤下计时。用户展开选择保持。Claude 的拒绝与执行错误分开记录，输出在桥接或展示层截断均保留截断标记。

正文按原生 turn／step／block 身份追加，在工具分组外直接显示；后续正文自然中断连续工具分组。Mods 仅在步骤生成器返回非空 `stopReason` 时发出 `step.complete`，主进程完成该步骤的正文，不等待整个 turn。真实 2.1.317 的取消会让生成器正常返回但 `stopReason:null`，因此不能把 `done:true` 单独作为正文完成证据；未完成段留给 `turn.complete` 标为中断或失败，早先完成段保持完成。首版不改模型交流指令、不额外生成过程说明；Agent 工具可展示父调用描述，子代理内部事件与公开 thinking 尚未接入。

2026-11-04（北京时间），定向 Vitest 五个文件共 43 项通过：claude-conversation、claude-mod-plans、claude-task-completion、conversation-output、conversation-turns。`npm run typecheck`、相关实现 ESLint 通过。Windows Claude Code 2.1.317 的原生专项 `npx vitest run tests/unit/claude-conversation-cli.test.ts -t 'streams interleaved commentary' --maxWorkers=1` 通过（设置 `JANUSX_TEST_CLAUDE_BIN` 指向该版本）；使用隔离配置、假 key 与 localhost 模型，确认三段正文各自在结束前流式到达、两次真实 Read 的顺序及目标投影、阶段结束状态、取消半段与同 session 后续恢复。新增取消断言曾暴露误标完成，按上述 stopReason 约束修复后复测通过。原始快照保存在忽略目录 `artifacts/claude-progress/native.json`。

浏览器运行 `npx playwright test tests/e2e/claude-progress.spec.ts tests/e2e/conversation-work-disclosure.spec.ts --project=island --workers=1`，设置 `JANUSX_TEST_CLAUDE_PROGRESS=artifacts/claude-progress/native.json`，共 13 项通过，包含真实原生快照回放、深浅主题、380px 窄窗、摘要切换与计时停止、正文交错、展开选择及五引擎折叠回归。主 Agent 检查 `activity-dark.png`／`activity-light.png` 截图，长目标省略、计时不挤出容器。原生进程与浏览器回放分开验证，不等同于真实供应商或打包 Electron 端到端验收；其它原生 CLI 集成用例本轮未运行，不把专项结果推广为完整版本兼容矩阵。

#### Claude 会话模型与强度

模型目录来自独立原生 `--print --input-format stream-json --output-format stream-json` 进程的 initialize 控制响应，不发送提示词，不创建第二个执行会话。`claude-models.ts` 读取 resolvedModel、displayName、disabled、supportsEffort 和 supportedEffortLevels，仅提供原生声明的能力，不复制 Codex 的 ultra。辅助进程使用同一 provider 环境和附加 settings，另设 disableAllHooks、空 tools、strict MCP 与 no-session-persistence，防止目录探测重复触发用户生命周期 Hook；响应后退出，超时或关闭会话时取消。未知／自定义当前模型仍显示原值，不猜测其强度能力；目录失败可重试。

`config.set(model)` 与原生 `/model`、`/effort` 会保存默认值，因此产品使用公开 Mods `turn.step` 改写主对话 model/effort，并通过 `$.env.set` 设置当前 worker 的 CLAUDE_CODE_EFFORT_LEVEL。只改 turn.step 时，若所选 effort 等于输入事件的值，原生可能把它视为未改动并退回新模型默认；worker 局部环境补足这一边界。空 effort 恢复启动时的环境并沿用原生推导，不承诺各模型固定默认强度。设置变更不产生模型请求、不重启 worker、不改用户 settings；主对话的终端输入同样使用所选值。模型锁定及 settings 各层的 maxEffortLevel／modelSettings 上限在应用前检查，原生仍拥有最终策略约束。

原生默认模型页脚不因 turn.step 改写而同步；终端 AbovePrompt 增加 `JanusX session` 行显示会话覆盖值。用户执行原生 `/model`、`/effort` 或 `/config` 时，恢复原有 effort 环境并撤销覆盖，将控制交回原生；其命令本身仍可能保存默认值。原生设置确认未结束时，对话提示回终端并禁止新发送。代价是保留两种设置语义，不能把原生默认标签宣称为当前请求模型。

验证探针为 `node scripts/claude-dual-mode/mods-probe.mjs --hybrid-settings --hybrid-empty --env-effort`，首次证据在 `artifacts/claude-dual-mode/2.1.316/mods-1793451370717/`，补强逐项 effort 断言后的复验为 `mods-1793452562246/`。Haiku/low、Sonnet/high、Opus/max、重复切换和原生输入均核对实际请求；`mods-1793451370722/` 的 `--flag-settings` 负对照证实运行中改附加 settings 文件不生效。动态目录证据为版本目录下的 `settings-catalog.json`。产品真实 CLI 回归进一步断言三组模型／强度传值、零额外请求、用户 settings 不变、原生命令接管和另一个 worker 的 high 上限拒绝 max。

该路径按 Windows 2.1.316 验证。模型目录不保证真实账户有调用权限，复杂第三方别名／策略组合未全覆盖；局部 env 会被后续子进程继承，虽然 turn.step 的模型改写排除子代理，仍不能承诺子代理强度完全不受影响。子代理、真实 provider 与长期资源测试是后续验证项；原生版本改变必须复验目录协议、Mods 行为和 env 优先级。

#### Ultracode 会话开关

Claude 的 Ultracode 是自动编排动态工作流的会话开关，与模型 effort 分开。输入区显示独立开关；开启与关闭保留当前 effort、会话 ID 和 JanusX 请求覆盖，不写用户默认设置。未取得原生确认、工作流未启用或原生模型不支持时禁止开启；任务执行、审批、阻塞问题与其它设置变更期间同样禁止切换。界面只采用 worker 确认的状态，失败不乐观翻转；切换已派发但回读失败时清除旧状态，要求检查原生终端。

当前桥接以 Claude Code 2.1.318 的公开 Mods `command.run` 执行 `/effort ultracode on/off`，不向 `CLAUDE_CODE_EFFORT_LEVEL` 填入 ultracode。Mods 没有运行时 getSettings 调用，状态读取通过同 worker 的 `/effort help` 与 `/effort status`，仅匹配本次命令之后成对的原生 command-name/command-args 与 local-command-stdout 结构化记录；不解析 ANSI，不接受助手正文作为确认。内部命令跳过 JanusX 原生设置接管 Hook，防止撤销 effort 覆盖。进入对话视图、原生模型／强度／配置命令结束及会话切换后重读；不在每个轮询周期执行查询。查询会在原生记录中增加本地命令，读取依赖该版本的英文输出与信封格式，格式不匹配时保留未知状态。未来 Mods 提供结构化运行时设置读取时，应替换这层兼容读取。

JanusX 的 turn.step 模型覆盖不改变原生会话模型，因此开关能力以原生模型为准。只有所选模型与原生模型一致时才允许从 JanusX 开启；不同模型时提示用户先在终端通过 `/model` 选择。已开启仍可关闭。该限制避免将单个请求模型的能力误报为工作流编排器的能力，代价是部分模型切换需要原生终端。Claude 2.1.284 起支持在较低 effort／上限下保留 Ultracode；不将它加入模型 effort 列表或排序。

验证入口：`tests/unit/claude-mod-ultracode.test.ts` 验证内部命令保留 medium 覆盖、拒绝不可用状态与助手伪确认；`tests/unit/claude-conversation.test.ts` 验证确认事件、失败状态、空闲与模型边界。`tests/e2e/conversation-settings.spec.ts` 的 Ultracode 用例验证独立开关、effort 切换、草稿、失败、未知／不可用状态及 380px 布局，截图在 `artifacts/ultracode/`。真实 2.1.318 的 `claude-conversation-cli.test.ts -t 'toggles Ultracode'` 使用隔离配置与 localhost 模型，核对同 worker 开关、用户 settings 不变、原生终端切换回读及不支持模型拒绝；不代表真实供应商的大规模工作流验收。原生 `/model` 可能发起非流式模型校验请求，不能与开关本身的零模型请求混为一谈。主 Agent 自检，无独立子 Agent 审阅。

本轮验证结果：相关单元测试 26 项、浏览器测试 2 项、真实 CLI 的 Ultracode 与既有流式／Esc／审批／设置回归各 1 项通过。类型检查、相关实现 ESLint、中英文一致性检查通过；Note 校验 327 篇、0 errors、17 条既有外部链接诊断。主 Agent 查看正常与 380px 截图，无横向溢出。

#### 停止与产品验证

停止先阻止该轮新增工具、取消回答，再等待所选工具的结构化结果，用原 tool_use_id 找 backgroundTaskId 并执行 TaskStop。真实集成发现 abort 返回早于 Bash 后台化结果，现有界等待结果到达，缺失或停止失败保留未知状态。停止范围为当前轮；空闲时选仍有活动任务的最近轮，避免结束无关旧服务。后台自然完成从原生 `prompt.submit` 的 `origin.kind=task-notification` 读取固定版本的 task-notification 信封，仅接受任务 ID 和 completed／failed／killed 状态；普通用户输入不参与解析。公开 `UserMessage.task` 保留为补充来源，两条路径去重，完成通知早于工具结果也不会恢复活动状态。原生 meta prompt 不当成用户气泡。

已知结束的任务跳过 TaskStop；停止时原生返回或抛出与所选 ID 完全匹配的 `No task found with ID`，视为任务已不在原生注册表中，按 missing 收尾，而非宣称成功杀死进程或正常执行完成。对话工具项暂显 interrupted，后续明确完成通知可以补正结果。权限拒绝、其它 ID 的错误和未知终止仍报错；逐个发布已确认的停止结果，避免后续任务失败使前面的成功丢失。控制器回执保留 completed／failed 结果，不统一覆盖为 interrupted。停止不回滚已完成写入，子代理、任意进程树和远端停止仍不在当前保证范围。前端在接受新消息及重绑终端时清除旧的本地操作错误；连接错误仍由当前快照展示。Tab 的 Hook 状态与对话工作状态仍各自投影，真实后台任务保留停止入口，不用 Tab 空闲直接清空任务。

2026-11-02 修复验证：`npx vitest run tests/unit/claude-task-completion.test.ts tests/unit/claude-conversation.test.ts tests/unit/claude-mod-plans.test.ts` 共 27 项通过，覆盖无 UI 通知、乱序、重复、任务消失、真实拒绝、部分停止及后续轮隔离。设置 `JANUSX_TEST_CLAUDE_BIN` 为本机固定 2.1.316 二进制后，`npx vitest run tests/unit/claude-conversation-cli.test.ts -t 'settles real background'` 通过：隔离配置与 localhost 模型夹具中，worker 无 attach 完成真实后台 Bash，另验证前台 Bash 经中断转后台后被实际停止，子进程退出且超过写入期限仍无副作用文件，随后在同一 session 继续下一轮（33.9 秒）。原始专项快照位于忽略目录 `artifacts/claude-completion-fix/native.json`。完整 CLI 旧用例两次停在连续输入 `CC_LIVE_FIRST／CC_LIVE_SECOND` 回显断言，未执行后续矩阵，不能据此宣称完整集成通过；专项初次因登录后的 setup TUI 未退出而失败，改为关闭自有 setup 进程后通过。浏览器 `codex-conversation.spec.ts` 与 `claude-completion-recovery.spec.ts` 共 37 项通过，覆盖新发送清除旧中断错误、后台结束撤下 thinking／停止按钮和恢复发送。类型检查与实现文件 ESLint 通过；Notes 校验 321 篇、0 errors、17 条既有外部链接诊断。以上不包含生产供应商请求或已打包 Electron 验证。

验证使用临时 home/config/workspace、假 key 与 localhost Messages SSE，不调用用户供应商账户。`JANUSX_TEST_CLAUDE_BIN` 指向上述原生二进制后，`npx vitest run tests/unit/claude-conversation-cli.test.ts --maxWorkers=1` 通过：空启动零请求、真实流式、终端与对话往返、重复发送去重、原生 Esc 后恢复、Write 允许/拒绝、原生 Enter 批准后旧审批失效、Bash 子进程停止且超过 9 秒写入期限仍无文件、后台自然完成，以及共享 daemon 中关闭一个 worker 后另一个仍可发送且上下文隔离。证据为 `artifacts/claude-dual-mode/managed-last.json`。

`npx playwright test tests/e2e/codex-conversation.spec.ts --project=island --workers=1` 九项通过（24.5s），覆盖 Claude 原生能力筛选、模型／强度选择、不提供 ultra、运行中设置禁用、后台停止与原 Codex 交互回归。`npx playwright test --config playwright.desktop.config.ts tests/e2e/desktop-claude-conversation.spec.ts` 最新真实 Electron 一项通过（52.5s），走实际启动开关、preload/IPC/PTY、原生信任和三轮同 session 切换。界面选择 Sonnet/high 后，对话第二轮、终端第三轮的实际请求均带所选模型与强度；选择操作无额外模型请求。测试明确等待原生假 key 确认落盘和异步设置提交完成。主 Agent 已查看 `artifacts/claude-dual-mode/desktop-model-picker.png` 与 `desktop-effort.png`。后续重点是私有 daemon 协议升级兼容、真实供应商、复杂并发工具/审批、compaction、长期运行及持久恢复；本次不宣称这些已完成。

定向回归为 `npx vitest run tests/unit/claude-conversation-cli.test.ts tests/unit/claude-conversation.test.ts tests/unit/codex-conversation.test.ts tests/unit/terminal-launch.test.ts tests/unit/terminal-officecli-path.test.ts --maxWorkers=1`，显式设置原生二进制后 30 项通过，其中真实 CLI 一项为 72.2s。包含设置权威事件、失败保留、更新中发送阻断、原生确认等待、启动中关闭、原生停止失败不报已关闭、事件去重、未知发送锁定与旧轮后台任务停止；后补原生确认门控断言的 Claude 八项单测单独通过。严格 unused 类型检查、相关源码 ESLint、双语键校验与 `npm run build:app` 通过；Notes 为 321 篇、0 错误、17 条既有跨仓链接诊断。主 Agent 自检，无独立子 Agent 审阅。

## macOS Claude 对话与 Codex 升级菜单

macOS 本地 Claude 会话使用原生后台任务。验证任务和会话身份后，JanusX 取得该任务的进程组，用它定位控制端点。两个视图共享同一个会话。首次进入未信任目录时，界面先展示信任请求，用户同意后继续原先选择的视图。实机回归见 `tests/unit/claude-macos-dialog-cli.test.ts`。

Codex 可在连接 app-server 前显示原生升级菜单。对话页识别该菜单后显示本地化的升级面板，展示 CLI 提供的版本，并提供立即升级、本次跳过和跳过此版本三个按钮。主进程验证提示 ID 和视图控制代次后向该会话发送单个数字快捷键。Codex 执行升级或记录跳过决定。面板在等待结果时显示处理状态，进入启动审阅或绑定线程后退出。终端视图沿用 Codex 自身的菜单。回归见 `tests/unit/codex-update-prompt.test.ts` 和 `tests/e2e/codex-conversation.spec.ts`。

## OpenCode、Pi 与 DSH 的原生接入

[OpenCode](../../../../src/main/terminal/opencode-conversation.ts)通过本机服务连接原生会话。界面按会话身份处理消息、待批准操作和问题。切换会话时要同步更新控制目标。

[Pi 扩展](../../../../src/main/terminal/pi-extension.js)接收 agent_start、message_update 和 agent_settled，使用 sendUserMessage 传入用户消息。[DSH 扩展](../../../../src/main/terminal/dsh-extension.js)把 followup 和取消交给当前 Agent，并处理 approval/request。两者经[扩展适配器](../../../../src/main/terminal/extension-conversation.ts)接入通用面板。进程活动、会话完成和用量分别取自对应来源。

真实 CLI 测试分别见 [OpenCode](../../../../tests/unit/opencode-conversation-cli.test.ts)、[Pi](../../../../tests/unit/pi-conversation-cli.test.ts) 和 [DSH](../../../../tests/unit/dsh-conversation-cli.test.ts)。测试依赖对应二进制和运行环境。

## OpenCode 原生会话切换

JanusX 管理的双模式 OpenCode 使用外层终端标签承载多个运行实例；原生 TUI 通过进程级 `OPENCODE_CLI_CONFIG_CONTENT` 覆盖 `tabs.mode=off` 与 `tabs.enabled=false`，不恢复或写入共享的内层 tab 列表。仍可打开 New session、主动新建或切换历史会话。覆盖合并已有 JSONC 环境配置，保留主题、快捷键及其他字段，不修改全局配置和原生历史；配置格式无效时在启动服务前明确失败。这样避免同目录的旧空会话在新 pane 中再次出现，以及窄窗内多层标签标题互相挤压；代价是双模式实例不提供 OpenCode 内层标签栏，需要多实例时使用 JanusX 的终端标签。

验证（2026-11-02）：`vitest run tests/unit/opencode-terminal-config.test.ts tests/unit/opencode-tabs-cli.test.ts tests/unit/opencode-session-startup.test.ts tests/unit/opencode-conversation-cli.test.ts` 共 11 项通过，类型检查与适配器 ESLint 通过。真实 Windows OpenCode 2.2.5 的对照复现两个保存 tab 加新会话显示三个 New session；修复后 80／45 列终端不加载旧 tab、不追加新 tab、不额外创建会话，保存文件字节不变，双向对话／新建／切换回归通过。画面证据取真实 PTY 输出与 xterm buffer；窗口捕获工具初始化失败，未验收用户 dev 窗口整体是否另有裁切问题。测试清理仍有既有 ConPTY 警告。若后续需要保留内层多标签，应引入按 pane 隔离的 tab 状态及单独布局验收，不能直接恢复共享 tab 列表。

OpenCode 代理不再把其他会话的历史读取或尚未成功的新建请求判为会话损坏。原生 TUI 成功新建会话或发送 `POST /api/session/{id}/view` 后，适配器回读身份与工作目录再绑定；清空旧会话投影、撤销旧控制代次，并通过既有回调同步原生会话归属。读取历史不改变绑定，失败请求保留原会话；切换期间暂停轮询与对话控制，旧轮询的迟到消息和错误不能污染新会话。

对话视图、发送或设置更新占用输入时，原生新建／切换返回 409。回读失败、响应丢失或切换交叠只暂停对话控制，保留终端操作；重新选择原生会话并确认后可恢复，不永久断开、不自动重发提示词。仍只管理当前服务与工作目录，其他引擎的身份保护不变。接口变化应更新选择信号适配，不能恢复“读历史即切换”的猜测。

验证（2026-11-02）：`vitest run tests/unit/opencode-session-selection.test.ts tests/unit/opencode-conversation.test.ts tests/unit/native-conversation.test.ts` 共 19 项通过，覆盖旧控制失效、同会话保留历史、未知结果恢复、迟到读回及旧轮询消息／失败隔离。Windows 真实 OpenCode 2.2.5 的 `opencode-session-startup.test.ts` 与 `opencode-conversation-cli.test.ts` 各 1 项通过，使用隔离目录和 localhost 模型夹具，覆盖启动、历史预览、失败新建、原生 `/new`、双向发送、返回旧会话、模型设置及取消。测试通过不代表所有上游版本或生产模型均已验收；强制回收 TUI 时仍有既有 ConPTY `AttachConsole failed` 警告。

## OpenCode 会话模型与强度设置

OpenCode 2.1.4 支持执行中的连续输入：适配器声明 liveInput，发送时向原生 `/api/session/{id}/prompt` 指定 `delivery: "steer"`。成功响应表示原生 inbox 已持久接收，不再用五秒内必须出现历史回显作为活跃输入的成功条件；轮询仍负责将待同步气泡替换为原生消息。公共控制器只对声明该能力的引擎放开活跃发送，历史编辑、审批／表单等待及设置修改仍受门禁，Pi／DSH 行为不变。接口依据为 [OpenCode API](https://dev.opencode.ai/v2/docs/api)。

2026-11-01 验证：20 项相关单测、4 项 OpenCode 浏览器回归、类型检查通过；真实 2.1.4 服务与 TUI、隔离 localhost 模型验证首个响应完成前接收两条输入，后续模型请求包含两条、原生 user item 回显完整、session 不变，取消与模型／强度切换回归通过（18.3 秒）。未验证真实供应商的内容采纳效果。

2026-11-01 在 Windows OpenCode 2.1.4 的隔离服务确认原生支持会话设置：`GET /api/model`、`/api/provider`、`/api/model/default` 按 `location[directory]` 返回当前工作目录的目录与默认模型；`POST /api/session/{id}/model` 接收 `{ model: { providerID, id, variant? } }`，`GET /api/session/{id}` 返回确认后的选择。未传 variant 时原生读回 `default`。在线[模型说明](https://opencode.ai/v2/docs/models/)与[API 文档](https://dev.opencode.ai/v2/docs/api)用于核对概念，兼容依据是本机固定版本实测；其它版本不再被版本门控拦截，实际兼容性由协议行为决定。

OpenCode adapter 独立开启 settings 能力，不修改 Pi/DSH 的基类默认能力。模型以 provider/id 区分，筛除未启用模型及不可用 provider，IPC 仅发布名称、身份和 variants，不传含凭据的原生 settings。强度选择保留原生 variant 名称和顺序并提供默认值；variant 也可能代表供应商自定义参数组合，不承诺所有模型具备相同思考档位。无 variants 的模型只显示默认值。设置只影响当前会话，不改全局配置，不提交模型提示词。

OpenCode 模型选择沿用公共弹层、字体、主题令牌、选中标记和键盘交互，在同一单列列表中增加供应商筛选与分组标题。保留完整 provider/model 调用身份，同时通过 `ConversationModelOption.provider` 单独传递供应商 id/name；显示优先采用原生名称，缺少名称的 `opencode-go`／`opencode` 回退为 OpenCode Go／OpenCode Zen，自定义供应商按各自身份显示。搜索匹配模型名、完整 ID 和供应商名称，并支持 Zen 别名。同一供应商下名称冲突时显示完整 ID，否则模型行不重复显示供应商；悬停可查原始身份，读屏选项名称包含供应商。

供应商筛选默认全部，关闭／切换会话后复位；筛选不修改模型。底部当前选择将供应商与模型分开显示，长名称省略但保留完整悬停提示。原生连接或配置变化后可使用“刷新模型”重读目录，不包含登录、购买或配置写入。为保持各引擎 UI 一致，不增加独立双栏窗口或另一套模型卡片；代价是长列表仍需要筛选或滚动。公共弹层按输入框上方的实际可用高度限高，避免窄窗空态中被模式切换栏遮挡。旧会话缺少 provider 元数据时保留原有列表，不猜测任意第三方来源。

2026-11-04 供应商展示验证：`opencode-conversation.test.ts` 8 项通过，覆盖自定义名称、Go／Zen 缺省名称、同名模型的独立身份和凭据不进入快照；OpenCode 2.2.5 的真实 `opencode-conversation-cli.test.ts -t 'shares terminal and dialog'` 1 项通过，确认配置中的 Team gateway 名称进入目录，模型／variant 的实际请求、原生设置及会话切换保持正确，模型服务为隔离 localhost。`opencode-model-picker.spec.ts`、`conversation-settings.spec.ts` 和 codex-conversation 中 3 项 OpenCode 用例共 18 个不同浏览器用例分轮通过；覆盖供应商筛选与搜索、深浅主题、380px 窄窗、键盘、失败保留选择／草稿、刷新入口及其他引擎设置回归。主 Agent 查看 `artifacts/opencode-model-picker/{dark,light}-grouped.png`，修复弹层标题遮挡后复验。Go／Zen 账户和付费模型未实际调用，不将浏览器目录夹具视为供应商服务可用性验收。

空闲且无待处理审批时允许修改；过期控制代次、重复并行设置、设置期间发送或切换视图均拒绝。确认来自原生会话读回；请求失败仅读回一次，不重发修改，无法确认时停用对话控制。已有 250ms 轮询增加会话设置读取，原生 TUI 修改可同步回来；修复前从历史 assistant 消息更新模型的逻辑已移除，设置代次屏蔽修改前发出的迟到轮询结果。终端代理在对话拥有输入或设置进行中拒绝原生 model/prompt 写入。额外轮询有本机请求成本，后续如统一事件订阅，应保持相同确认和过期结果边界。

验证入口：`npx vitest run tests/unit/opencode-conversation.test.ts --project=unit` 覆盖目录隔离、凭据不进入快照、默认值、忙碌/过期/并发控制、失败读回和轮询竞态。设置 `JANUSX_TEST_OPENCODE_BIN` 为本机 2.1.4 后执行 `npx vitest run tests/unit/opencode-conversation-cli.test.ts --project=integration`：隔离配置、真实服务与 TUI、localhost 模型，验证切模型及自定义 variant 后对话和终端的实际请求均使用新模型/强度，设置本身不调用模型，原生接口改回默认后对话同步。`npx playwright test tests/e2e/codex-conversation.spec.ts --project=island --workers=1` 验证公共输入框的模型选择、自定义强度、恢复默认和草稿保留；这是 IPC 替身界面测试，本轮没有完整 Electron OpenCode 验收。

## 斜杠命令目录与技能选择：原生接口验证

动态目录及命令调用已接入产品，实际边界见下方“公共控制与命令系统落地”。用户要求输入 `/` 后展示带图标的功能与技能，并保留 Codex、Claude、OpenCode、Pi 的差异。以下保留实施前的真实原生接口探针与反例，不能把 SDK 验证自动等同于后台双模式支持。验证与实施由主 Agent 直接完成，没有委派独立审阅。

2026-11-02 在 Windows 使用真实安装的 Codex 0.166.0、Claude Code 2.1.316、OpenCode 2.1.4、Pi 0.85.1，执行[原生探针](../../../../scripts/slash-command-probe.mjs)。命令为 `node scripts/slash-command-probe.mjs`，也可追加 `codex`、`claude`、`opencode`、`pi` 选择引擎。脚本精确检查版本，以临时目录、自建技能、假密钥和 localhost 模型接收器验证目录与消息构造；不使用用户供应商凭据，不向生产模型发送请求。接收器故意返回 400，验证边界为原生展开后的出站载荷，不代表模型成功完成技能任务。子进程会退出，Claude 测试 daemon 只在新建 CLAUDE_CONFIG_DIR 内停止。

### 各引擎已验证结果

| 引擎 | 目录与元数据 | 调用结果与产品缺口 |
| --- | --- | --- |
| Codex 0.166.0 | `skills/list` 按 `cwds` 返回 `name/description/path/scope/enabled/pluginId/interface`。测试 `agents/openai.yaml` 的 `displayName/shortDescription/iconSmall` 正确投影；新增技能后 `forceReload: true` 能发现 | `turn/start.input` 同时携带 `$probe-skill` 文本与 `{type: 'skill', name, path}`，localhost 请求包含技能正文。可按现有 app-server 通道接入；图标仅验证元数据与路径，未验收 UI 渲染。未验证完整内置斜杠命令目录 |
| Claude 2.1.316 | stream-json 的 `initialize` 控制响应包含 `commands`，返回 `name/description/argumentHint`，部分内置项另有 `aliases/builtin`。自建项目技能出现，`user-invocable: false` 的技能不出现；本次未发现独立图标字段 | SDK 的 `/probe-skill ARGUMENT_MARKER` 会展开正文及参数。但现有 daemon `reply` 通道曾在 `ok: true` 后把 `/probe-skill DAEMON_ARGUMENT_MARKER` 原样送入模型，没有技能正文。SDK 成功不等于当前后台双模式可执行 skill；不能只放开 parser 拦截 |
| OpenCode 2.1.4 | 经认证的 `GET /api/command` 与 `GET /api/skill`，使用 `location[directory]` 定位工作目录。command 只有 `name/description`；skill 包含 `id/name/description/path/content`，schema 另允许 `autoinvoke`。本机 `/openapi.json` 给出对应契约 | `POST /api/session/{id}/command` 的 `{name: 'team/review', text: 'ARGUMENT_MARKER'}` 返回 204，模型载荷包含展开的模板和参数；`POST .../prompt` 的 `skills: [{id: 'probe-skill'}]` 返回 200，载荷包含技能正文。可复用现有服务连接，但需要独立 command 请求及结构化 skill 附件 |
| Pi 0.85.1 | RPC `get_commands` 和运行中扩展的 `pi.getCommands()` 都能给出 extension、prompt、skill；真实结果以 `sourceInfo` 保存 path/source/scope/origin/baseDir。技能名为 `skill:probe-skill`；内置 TUI 操作不应由该目录推断 | RPC `/probe-extension` 执行了自建回调；模板与 skill 在 localhost 请求中展开。扩展 `pi.sendUserMessage('/skill:...')` 默认发送原始文本；传 `{expandPromptTemplates: true}` 才出现技能正文。本次产品仅对显式 invoke 设置该选项，普通消息仍保持原语义 |

OpenCode 冷启动时曾以 200 返回空目录，稍后注册完成才出现自建 command/skill。探针使用有界轮询等待测试条目出现；产品须单独表示加载/失败/空目录，不能把启动瞬间的空数组永久缓存。首轮探针曾漏传服务认证而返回 401，后续使用临时 OPENCODE_SERVER_PASSWORD；这不是接口不存在。V2 有 `experimental.session.skill` 激活接口，但本轮只读取其 schema，没有执行；已实测的是 prompt 的 skill 附件路径。

Claude 后台探针最初因临时工作区未信任而无法启动，补入仅针对临时目录的信任状态后取得明确的原样转发反例。其后固定延迟或等待 SessionStart HTTP hook 的探针出现就绪超时；空后台会话在首次输入前不保证触发该 hook，不能将这一探针假设直接归因为产品启动故障。修订后仅在测试中读取所属 job 的原生日志，观察输入提示符后再发送，复测通过了“后台 reply 原样转发、不展开技能”的负向断言。日志观察仅是探针门控，不建议产品依赖 ANSI 解析；实施前仍需核实同一 worker 内真正的命令执行入口和权威回执。不得为调用命令新开第二个执行会话，并把它冒充当前终端会话。

### 证据和复现边界

`artifacts/slash-command-probe/1793587197512/report.json` 记录四家目录/协议探索，其中 Codex reload、Claude SDK 隐藏技能过滤、OpenCode command/skill 附件、Pi 扩展与模板展开均通过；该轮还没有 Claude daemon 子用例。`1793587334783/claude-requests.json` 中的后台请求含 DAEMON_ARGUMENT_MARKER 及原始斜杠文本，却不含 CLAUDE_SKILL_BODY_MARKER，daemon 回执为成功；该轮按“应展开”的假设检查而失败。`1793587524580/report.json` 记录错误就绪假设导致的 SessionStart 超时；最终全引擎运行 `1793587579031/report.json` 中 Codex/OpenCode/Pi 通过，Claude 仍受该假设影响；修订门控后 `node scripts/slash-command-probe.mjs claude` 的 `1793587711684/report.json` 通过，包含 SDK 展开成功、隐藏技能过滤、daemon 原样转发断言与 daemonCleanup=0。这里的“通过”表示验证了实际行为，不表示后台技能已可执行。原始报告和请求载荷位于忽略的本地 artifacts，不是随仓库分发的文件；版本、复现代码与结论保留在仓库。

资源隔离有实际边界：早期 OpenCode 探针即使替换 HOME/USERPROFILE 仍发现 Windows 用户目录下的兼容技能，修订后用 OPENCODE_TEST_HOME 和禁用 Claude 兼容技能的测试环境隔离；这些测试变量不得复制进产品启动配置。Claude 在临时目录中仍可能读取祖先 CLAUDE.md，因此不能声称“完全没有读取用户配置/指令”。所有记录仅保存在本机，模型接收器始终为 localhost，未使用用户认证信息。生产供应商、远端运行环境、插件同名覆盖、目录变更通知、参数补全、原生 TUI 焦点和 JanusX 菜单均未验收。

### 建议的公共契约与实施顺序

公共菜单负责展示、图标、搜索、分组和键盘；adapter 提供当前运行环境下的真实目录及执行方式。条目需要稳定 id、原生调用名、显示名称、说明、类别、来源、可选图标、可选参数提示、可用状态和执行方式。模型/权限类操作打开选择器；有参数的命令先补全输入；技能选择保留用户继续提问的空间。Tab 只补全，Enter 的行为由条目类型决定，Esc 保留草稿；菜单打开时优先于输入历史。没有原生图标时用统一的类型图标，不能从名字猜来源或执行能力。Claude/OpenCode/Pi 本轮目录不足以提供与 Codex 相同的图标元数据。

现有 `parseConversationSlashCommand` 不支持 `:` 或命令名中的 `/`，会漏掉 Pi `/skill:name`、插件命名空间和 OpenCode `/team/review`。新解析应结合当前引擎目录，保留 `/tmp/report.md` 等路径输入，不能简单把所有 `/` 开头内容都拦成命令。来源不同的同名项保留原生标识及覆盖结果；按 engine、运行环境、cwd 和目录版本隔离缓存，远端不能读取本机 skills 充数。主进程重新验证条目和会话身份，renderer 不能用任意文件路径冒充已加载技能。

实施优先接通 Codex 的结构化 skill 与 OpenCode 的 command/skill 两条路径；Pi 在现有扩展桥中增加目录事件和显式命令类型；Claude 在找到可靠的同 worker 命令路径之前，只能展示明确的终端降级入口，不能标为对话可执行。统一列表不要只增加六个硬编码项的图标，也不要把系统操作、模板展开和技能引用混成同一种普通 prompt。

文档依据：[Codex App Server](https://learn.chatgpt.com/docs/app-server)、[Claude skills](https://code.claude.com/docs/en/skills)、[OpenCode V2 commands](https://dev.opencode.ai/v2/docs/commands/)、[OpenCode V2 skills](https://dev.opencode.ai/v2/docs/skills/)。Pi 以本机 0.85.1 的 `docs/rpc.md`、`dist/core/extensions/types.d.ts`、`dist/core/agent-session.js` 及上述真实进程探针为准；安装包文档部分例子仍用 location/path，实际返回已是 sourceInfo，产品应采用实测契约。Claude Mods API 在线文档本轮读取失败，不据此推断存在可用的通用 command.run 路径。

前期探针维护校验：`node --check scripts/slash-command-probe.mjs` 通过；当时 `npm run check:notes` 验证 321 篇 harness Notes，0 errors，17 条既有外部链接诊断。该阶段只新增验证脚本并维护文档；随后产品实施如下。

### 公共控制与命令系统落地

2026-11-02，确认原有 CodexConversation、ClaudeConversation、NativeConversation 重复维护快照初始化、发布计时器、revision、模式/epoch 校验、提交去重和 busy 状态，而且存在漂移：Native 接受 100000 字符而显示只保留 32000；Claude 发送中仍可切换视图；各家 commandId 指纹字段不一致。这些职责已通过组合收敛到 `conversation-session.ts`，三条入口均使用同一控制实现，没有把 Claude 或 Codex 强行继承进 NativeConversation。

公共提交预算统一为 32000 字符、每个运行实例最多 2000 个提交身份；身份包含操作类型、输入/条目、控制代次以及发送方式和附件。重复身份复用原 promise，改变语义则拒绝；失败身份也保留，不自动重发。发送或设置更新期间禁止切换模式，关闭后拒绝控制。显式纠偏以 `capabilities.steer` 声明，当前仍只有 Codex/OpenCode；公共校验按能力判断。输入框不显示投递方式选择，普通发送使用原生输入行为，按 `capabilities.liveInput` 决定能否在工作中派发。原有 renderer outbox、原生 RPC pending 与提交去重承担不同职责，分别保留。

`conversation-catalog.ts` 统一目录刷新、版本与调用回执，目录按 controller 实例持有，工作目录来自原生启动参数。IPC 的 invoke 只传 entryId、catalogRevision、arguments、commandId 与 controlEpoch，不能传任意 skill 路径；路径或实际原生 ID 由主进程已加载条目闭包持有。调用前检查当前控制权、目录版本和空闲状态。目录最多展示 1000 项，回执保留最近 100 项。原生命令目前不进入普通文字 outbox，不支持忙时排队，也不附带输入区文件引用；输入区有附件时禁用调用。

| 引擎 | 产品目录与执行路径 | 本轮真实进程验收 |
| --- | --- | --- |
| Codex | `skills/list` 刷新；显示名/说明采用原生 interface；`turn/start` 携带 text 与 skill 对象 | `codex-conversation-cli.test.ts` 的 structured skill 用例通过，localhost 请求同时含技能正文和参数，thread 不变 |
| OpenCode | `/api/command`、`/api/skill`；嵌套命令走 `/command`，skill 走 `/prompt.skills`；空目录有界重读并允许手动刷新 | `opencode-conversation-cli.test.ts` 通过，`team/review` 参数和自建 skill 正文均进入本地模型；既有发送、设置、取消和原生终端互通回归通过 |
| Pi | 通过现有认证桥读取运行中 `pi.getCommands()`；显式 invoke 才设置 `expandPromptTemplates: true`，原生侧再次检查名称/source | `pi-conversation-cli.test.ts` 通过，本地扩展命令写入标记且没有模型请求，普通发送与取消回归通过 |
| Claude | 从只读 SDK initialize 获取模型与命令目录。会话重置使用 Mods command.run，其他目录命令交给所属原生终端。 | `claude-conversation-cli.test.ts` 覆盖目录、流式输入、审批、原生 Esc、Bash 停止和关闭所属 worker。重置命令见[原生指令执行与会话切换](#原生指令执行与会话切换)。 |

命令回执表示 native API/扩展已接受调用，不表示模型完成任务。Pi 的 `pi.sendUserMessage` 是 void API，因此其 accepted 表示交给原生调度，不是扩展 handler 已完成；真实测试另检查 handler 的文件结果。请求异常保守记为 unknown，保留草稿及错误供用户检查，绝不自动重试。普通消息仍使用原生 user item 正文回显确认，不用技能展开正文去匹配原始斜杠文本。

菜单保留适配过的会话操作，并加入各家原生目录、类型图标、类型/终端执行标识、名称和说明搜索、参数提示、加载/失败与刷新入口。Tab 补全不执行，Esc 保留草稿；冒号命名和已知嵌套路径可识别，普通绝对路径保留文本语义。原生已接受时清空未被用户修改的草稿，保存原始命令到输入历史，并展示接受反馈。采用统一类型图标；原生自带图片图标、参数候选值和目录变更推送未接入。Pi、DSH 增加安装包内置目录，目录外单段指令也可明确选择原生终端执行；终端交接使用独立 handedOff 回执，不显示为原生命令成功。

验证记录：`npx vitest run --project=unit` 对 conversation-commands、native-conversation、codex-conversation、claude-conversation、opencode-conversation、conversation-outbox、conversation-input-history 七个测试文件共 66 项通过，包含四家“调用后立即 dispose，原生派发不得发生”的竞态断言。命令菜单/输入历史浏览器用例最终 7 项通过。浏览器首轮完整 43 项中 42 项通过，发现 effort 搜索遗漏原始 id，修复后该用例及相邻强度选择用例复测 2 项通过。`npm run typecheck`、相关实现 ESLint、`npm run i18n:check` 通过；`npm run check:notes` 为 321 篇、0 errors、17 条既有外部链接诊断。

上述验证使用隔离夹具或 localhost 模型。真实供应商、远端、其它 CLI 版本与 Claude 同 worker 技能执行未验收。工作区实施前已有大量未提交变更，先保存本地基线到忽略目录 `artifacts/conversation-command-baseline`；不能把这些既有变更一起宣称为本轮改动。

### 图片产物、预览与参考图复用

输出图片、附件卡片和输入框内的图片引用共用模态预览样式。弹窗和图片居中于当前窗口，窗口缩小时按比例缩小图片并保留关闭按钮的空间。

正文中未附带链接的可读 Markdown 图片和输出图片卡片共用放大预览。默认适合窗口，原尺寸下可在弹窗内滚动。展开的预览随同一会话保留到流式归档之后，关闭时焦点返回图片，原缩略图已经卸载时返回对话区。独立的本地 HTML、PDF、Markdown 链接和显式可视化产物在正文显示为「文件名＋打开预览」，进入已有文件查看器。来源引用与正文中的普通链接保留原文和打开方式；Janus 对话按对应消息的工作区解析相对路径。

输入区图片附件使用缩略图卡片，覆盖拖入、截图粘贴、文件选择、工作区图片引用与产物参考图。行内图片引用由文件名提供文字基线，缩略图独立垂直居中，避免图片底边抬高标签、导致与相邻正文错位。卡片保留文件名和移除按钮，点击可放大，Esc／关闭按钮／背景点击退出；关闭后焦点回到预览入口。图片从既有本地资源读取器加载，不向草稿存储写入图片字节；草稿重建时按引用路径恢复。加载或解码失败显示不可用提示，仍能移除；普通文件保持标签展示。预览不改变现有附件限额、提示词包装及原生图片发送路径。

2026-11-02 输入图片预览验证：`playwright test` 的 conversation-attachment-preview、conversation-attachment-recovery、conversation-context 与 conversation-composer-layout 共 10 个不同用例分轮通过；首轮两个 page.goto 加载超时的用例以单 worker、60 秒超时复跑通过。覆盖拖入／粘贴缩略图、放大关闭与焦点恢复、草稿重建、移除、不可用提示及原生图片路径发送。主 Agent 查看 `artifacts/conversation-composer/attachment-preview.png`，380px 窗口无横向溢出。`npm run typecheck` 和两个相关组件的 ESLint 通过。图片读取使用固定 PNG 浏览器夹具，未执行真实桌面拖拽或模型视觉调用。

对话模式已增加图片产物链路，复用当前 CLI 的工具/skill，不新增生图供应商、密钥配置或独立执行会话。图片输入能力不等于生图能力：实际生成仍取决于当前原生工具和账户。菜单中的真实 skill 入口继续沿用原生目录，不从名称推断生成能力，也没有添加伪造的通用 `/image` 指令。

`ConversationItem.images` 保存图片身份、loading/ready/unavailable 状态、本地缓存路径、MIME 和错误；snapshot 不携带图片 Base64。主进程与 Pi 扩展共用 `conversation-images.js`，按图片内容哈希保存到会话资产目录下的 `images/`。每张最多 8 MiB，每个结果最多 8 张；读取本地文件时有界读取，按文件签名接受 PNG/JPEG/GIF/WebP，拒绝 SVG、非图片、空内容及自动网络读取。原文件被覆盖后已缓存的图片仍可用；缓存是持久文件，不随单个 worker 临时目录清理，目前没有自动总容量回收。现有会话恢复机制之外，不新增图片会话持久化保证。

Codex 生图成功时，结果卡显示状态和图片。生成提示词 `revisedPrompt` 保存在原生事件里，实时结果、恢复会话和分页历史只将 `failure` 映射为生图条目的正文。助手在普通带图回复中写的说明随图片展示。[会话适配补丁](../../../../vendor/janus-agent/codex-image-result.patch)

| 来源 | 接入行为与验证边界 |
| --- | --- |
| Codex 0.166.0 | 本机 `app-server generate-json-schema` 确认 `imageGeneration` 的 savedPath/result/fileId、failure 等字段。转换器支持 savedPath 与内联 result，保留生成中/失败状态。只有 fileId 而无可读取数据时明确显示不可用，不猜测附件 payload。该事件投影有单元覆盖；真实生图服务未调用 |
| Pi 0.85.1 | 原生扩展观察 assistant/toolResult 的结构化 image 内容，落盘后才经认证桥发送引用。真实 CLI + localhost 模型调用测试工具，返回 PNG 并显示为 ready，快照无图片字节；普通发送、去重与取消回归通过 |
| Claude/OpenCode/Codex/其他 NativeConversation | 仅已完成的 `agentMessage` 正文中的显式本地 Markdown 图片进入同一缓存与卡片；命令、工具、推理和文件变更等记录不自动扫描。使用 Markdown 语法树识别图片，排除围栏代码、缩进代码、行内代码和转义示例；正文转普通文件链接时只修改实际图片节点，保留代码原文。工具若返回结构化图片仍沿用原生附件链路；纯文本工具输出中的图片链接需由助手在正文引用后才生成卡片。Claude/OpenCode 事件投影有单元覆盖；Codex 真实 CLI 验证同一 skill 会话返回本地图片后形成 ready 产物 |

原生探针有两个明确边界：在 localhost Responses 夹具直接注入 `image_generation_call`，Codex 本轮未发出对应会话图片事件，不能把这一模拟载荷当作真实生图服务验收；Pi 的 `sendMessage` 自定义展示消息未经过当前扩展的 message 事件回调，因此不把 custom message 图片列为支持。改用可观察的文件结果和真实工具返回进行端到端验证，不新开旁路会话冒充原生结果。

输出图片卡片和正文中未附带链接的图片可直接复制。图片解码后即可复制，流式回复无需等到结束。剪贴板写入原尺寸 PNG 位图，复制成功或失败会在按钮处反馈。外链图片由浏览器按站点的跨域读取权限处理。保存文件和作为参考图继续从产物卡片操作。

图片卡片不藏进已完成过程折叠区；支持缩略图、模态放大/Esc 关闭、保存和“作为参考图”。保存 IPC 只接收 terminalId/itemId/imageId，主进程查找已登记产物，再打开系统保存对话框复制到用户选择的位置；取消不写文件。参考图保留已有草稿，去重后加入现有附件区，遵守 8 个附件上限。Codex 下一轮仍走 localImage；其他引擎沿用文件上下文，不能据此宣称支持直接视觉输入或图像编辑。丢失、超限或解码失败的图片显示不可用，保留文字记录，不出现可点击的无效保存/引用操作。

浏览器 `conversation-images.spec.ts` 与 `conversation-context.spec.ts` 共 5 项通过，覆盖预览、保存请求、缺失文件、草稿保留和下一轮 localImage；真实系统保存窗口未自动操作，主进程导出函数另用真实文件测试身份校验、取消与复制。`codex-conversation-cli.test.ts` 的 generated image 用例及 `pi-conversation-cli.test.ts` 通过，使用真实安装 CLI、隔离目录、固定 PNG 和 localhost 模型，不代表调用了生产生图服务。

收尾回归：图片、输出、四家适配器、命令、上下文和 outbox 共 9 个单元测试文件、77 项通过；缩略图按可视区域延迟加载后，图片浏览器用例 2 项复测通过。类型检查、相关实现 ESLint、国际化检查和 diff 空白检查通过；Note 检查 321 篇、0 errors，保留 17 条既有外部链接诊断。

## 取舍与仍需验证的事项

按引擎和 CLI 版本分别验证新建、恢复、执行中切换、提问与审批、取消、重连和长历史。需要同时确认原生会话数量、实际执行次数和展示内容。模拟事件只能覆盖投影逻辑，真实账户、第三方代理、原生扩展和不同平台的行为仍需各自核实。

## 早期研究与证据

早期方案参考 Codeg 和 ZCode 的适配器与显示分层。外部实现不能证明本地引擎支持某项功能。旧方案对照和逐次实验保留在 Git `fed506c40eb46dbf8d7180ceb7c336448481341e:.agents/notes/workbench/terminal-dialog-dual-mode.md`。
