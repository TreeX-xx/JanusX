---
{
  "schema": "harness-note/2",
  "id": "e22d4cdb-c2aa-5a6c-ae54-945ea26e91ce",
  "kind": "decision",
  "lifecycle": "implemented",
  "created": "2026-09-13",
  "class": "feature",
  "extensions": {
    "r6Organization": {
      "sourcePath": ".agents/notes/2026-09-13-agent-note-hifi-optimized--e22d4cdb.md",
      "sourceHash": "c07a5cb2cc96671c30033bc90907ecec4d20626916844402f8eec7e933273f18",
      "originalBodyHash": "a3131824606ff8a82e1529230aab75392ede3d7e32973b7a581036f1b1152533",
      "category": "formal",
      "reason": "Retains the source decision in implemented lifecycle; body documents 灵动岛运行态/一级展开/通知面高保真对齐（hifi Optimized）. No age-based archival.",
      "edits": ["Removed redundant Agent Note title prefix","Removed lifecycle duplicated by frontmatter"],
      "baseline": {
        "revision": "d59d9a8808cf2e3a2f02520144d8371a20ebdf56",
        "path": ".agents/notes/implemented/feature/2026-09-13-island-hifi-optimized-alignment.md",
        "sourceHash": "c07a5cb2cc96671c30033bc90907ecec4d20626916844402f8eec7e933273f18",
        "originalBodyHash": "a3131824606ff8a82e1529230aab75392ede3d7e32973b7a581036f1b1152533"
      }
    }
  },
  "updated": "2026-12-16T06:34:09.704Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/79376f00-68e9-4883-9b41-04be2942d8a8"
}
---
# 灵动岛运行态、通知胶囊与高保真对齐

## Problem

`design/Janus-Island-交互与通知形态高保真总览-Optimized.html` 定稿了三处 UI 升级，与现行实现存在断层：运行态折叠胶囊只有 radial 绿雾与白眼 EQ，缺少翡翠绿 Conic 流光环与眼睛本身的绿光；一级展开胶囊直接继承岛体不透明皮肤，没有设计稿的 20px 级毛玻璃质感，LED 无光晕、success 仍用橙色（设计稿定稿为翡翠绿）；托盘通知行没有 severity 左缘细线与任务型微进度条，钉条 banner 还是中性药丸形而非暗金玻璃条。

### 灵动岛一级展开重设计为通用通知胶囊
灵动岛一级展开（单击折叠胶囊后的 peek 态，300×74 胶囊界面）与全局 UI 风格割裂，且内容分发不可扩展：

1. **风格割裂**：peek 用 `janus-peek-sigil + halo + 双眼` 的人格化神眼语言与近黑不透明底，不消费 `--shell-*` 令牌，也没有全局浮层统一的玻璃磨砂质感（`docs/ui-style-guide.md` §6/§8.7），排版不符 §3 的 kicker 层级规范。
2. **动效平淡**：形变用 `cubic-bezier(0.16,1,0.3,1)` 纯 ease-out，无 iPhone 灵动岛式的弹性加载观感。
3. **内容硬编码**：`JanusIsland.tsx` 中 `peekTitle/peekSubtitle/statusText` 三条 if-else 链（maintenance → product → knowledge）串行判断，每新增一种通知都要改 Island 主组件。
4. **空态死路**：知识召回无命中时单击只显示"Knowledge / 无知识匹配 / KNOWLEDGE // NO MATCH"，无行动出口。
5. **二级展开通知缺口**：`double-activate` 时 `hideKnowledgePeek` 直接丢弃通知；`stage === 'expanded'` 期间新通知被 `receiveKnowledgeTrace` 静默吞掉，无任何展示面。

同时需适配"产物工作区"（Note: `implemented/feature/2026-09-13-product-workspace.md`）与知识库两条已上台链路；一级展开后续将承载更多通知来源，必须先建立通用模型。

旧设计中的一级展开指 `peek` 通知摘要，二级展开指 `expanded` 面板。当前标题栏入口见下节。

## Decision

### 右上角的 Janus 角色

Janus 位于标题栏右上角控件组的最左侧，运行指示器紧邻其右，再往右是工具和 Windows 窗口按钮。快捷提问和通知在角色下方沿其右边缘打开。完整对话展开时，46 × 44 像素的收起按钮留在角色原位。点击书本按钮时，对话保持原位和尺寸，备忘录沿按钮向左展开。左侧空间不足时，备忘录可用对话下方的余量，或在原框内切换工作面。

折叠形象和顶栏的收起图标都使用 32 像素宽的画布。常用形象的切角前板约 24 × 18 像素，静默时合眼并保留背板。三款特殊形象静默时收起背板。鼠标距点击区边缘 14 像素以内，或键盘焦点移到角色上时，双眼睁开，背板使用自选颜色或造型的默认配色。[各款形象与配色](ideas/janus-functional-character.md)鼠标离开 22 像素后回到静默态。两个距离之间的缓冲让指针在边缘轻微移动时形象保持稳定。靠近只唤醒角色，输入焦点留在当前编辑器。

快捷提问、通知和 Git 交接期间，角色保持激活。拖入差异时角色向来源侧倾，阅读时低头，完成时弯眼点头。减少动态效果时直接呈现对应形态。需要处理的事件和主动设置的提醒在角色下方展示，并沿用通知记录中的操作目标。

切换工作区时，折叠顶栏中的 Janus 先看向侧栏的目标行，身体随后轻倾，背板沿自己的轮廓稍作错位。自定义图片跟随身体轻倾。同向连续选择只延长注视，反向选择从当前姿态转向。最后一次选择后停留到约 0.82 秒，再用约三分之一秒回正，与下方名称提示的退场衔接。首次选择、重复选择和更新工作区资料时省略动作。快捷提问、角色互动、通知与阅读优先，减少动态效果时直接显示工作区名称。

折叠的 Janus 在角色下方显示目标工作区名称，方便侧栏收起时确认选择。连续切换直接替换名称，最后一次选择后停留 1.2 秒。提示让指针穿透，键盘焦点留在原处。快捷提问、下拉手势、通知、运行详情和完整对话优先显示。减少动态效果时，名称静态显示。

顶栏角色收到单击或 Enter／Space 后先用当前配件回应。有待办时打开待办卡，已选中的请求保持不变。没有待办时直接打开快捷提问。点击数字角标或操作卡片会取消尚未执行的单击，避免延迟动作覆盖用户刚刚选择的内容。Esc 收起输入并将焦点还给角色。普通问题进入完整对话；阅读 Git 差异时，输入框显示文件和行号，结果回到该差异下方。快捷输入的铃铛和下拉角色均可查阅通知历史。数字角标也能打开待办，右键可将角色放到桌面。[桌面陪伴与提醒](ideas/janus-functional-character.md)

双击角色打开完整对话。带双眼的前片随面板移到聊天标题左侧，当前造型的背板留在顶栏原位。背板中央的向上箭头表示可以就地收起。备忘录与对话位于标题栏下方，书本展开后仍可点击背板收起对话。鼠标悬停或键盘聚焦背板时提示「收起对话」。单击背板或聚焦后按 Enter／Space，前片归位与背板重合，焦点回到 Janus。系统启用减少动态效果时，两处直接切换到位。

### 胶囊与对话面板对齐工作台（2026-11-28）

通知预览、阅读面与对话面板使用主题画布和浮层阴影。

展开面板统一绘制顶栏、会话侧栏与正文的背景。独立对话面板展开后最大为 760 × 540 像素，窗口较小时随可用宽高收缩。深色主题在 Janus 标识附近取工作区侧栏的浅梅紫色，向右、向下淡入统一的石墨灰。纯白与纸面主题使用各自的画布和输入面。宽屏会话列表占 184 像素，通过淡底短线标出当前行。列表与正文之间留白，流式及已完成的回复均使用 15 像素字号。输入框减小单行留白，支持多行增长并保留聚焦边框。视口宽度不超过 640 像素时，会话选择器接替侧栏，正文和输入框占用整列。深色、纯白与纸面主题共用这些规则。以下按日期保留旧版视觉与交互决策。

### 通知轻展开与主动查阅（2026-11-03）

2026-11-03 补充：删除自动化卡片时，按定义 ID 清理其当前预览、排队通知和保留历史，并同步未读数，其他来源的通知保留。渲染 store 拒绝该卡片迟到的完成事件和定位，宿主关闭对应系统通知；整卡生命周期与验证归[自动化专题](../../plugins/automations/automation-platform.md#当前实现与验证)。

用户测试发现通知只有横向变宽、正文丢失、轻点先关闭，以及收起即清除记录，导致一分钟提醒难以察觉和回查。该版采用三级展示：待机胶囊保持原双眼，单击胶囊或键盘 Enter／Space 查阅历史；新通知轻展开至 352×96px，显示来源、时间、两行正文及查阅／任务操作；主动点击进入最大 360×420px 的可滚动阅读面。窄窗按可用宽高收缩，颜色消费主题令牌，减少动态效果时直接到位。

通知展示期间停用待机悬停缩放，避免阅读面与操作按钮持续移动。正常预览停留 6 秒，悬停或键盘焦点位于岛内时暂停计时；超时和显式收起只结束当前展示。正文和查阅按钮直接打开阅读面，通知控件不参与眼睛的单双击仲裁。关闭、外部点击和 Esc 保留记录；只在主动展开某条或执行操作时将其标为已读，清除已读／全部清除是单独操作。

2026-11-04 入口与视觉收敛：移除折叠 Island 右侧独立铃铛，将该位置留给运行条；用户先后否定右上角圆点与底缘微亮，现采用安静待机，不再添加常驻未读装饰。新通知仍显示到达预览，未读数在展开态通知入口呈现。胶囊的无障碍名称包含未读数，阅读面关闭后焦点可返回胶囊。Chat 内入口使用收件箱线性图标、通知文字和中性计数；普通、未读、悬停、选中和键盘焦点均消费中性主题令牌。通知列表用文字与字重表达未读、淡底表达展开项；操作按钮为细框和轻底色，只有失败／需注意来源保留状态色。Chat 通知托盘按内容收缩到窗口允许的高度上限，长内容在列表内部滚动，正文、清理操作与任务定位继续共用通知模型。

预览和阅读面不继承纸面主题的待机橙红悬停边框，也不继承减少动态效果模式下的悬停缩放；减少动态效果时胶囊皮肤和通知入口的颜色过渡一并停用。此节取代下文历史通知控件的橙色强调约定，原 Janus 眼睛和运行语义继续沿用既有主题。

静默待机验证（2026-11-04）：移除底缘提示后，通知、Island 交互、自动化任务和对话路由最终合计 56 个浏览器用例通过、2 个既有圆桌用例跳过。桌面实测发现关闭阅读面后返回焦点的胶囊仍受悬停呼吸缩放影响；聚焦胶囊现停止外壳缩放，保留眼睛动态。实际一分钟通知、正文查阅、Esc 保留、鼠标重新打开、查看任务、修改周期、停用与重启恢复整条用例通过。记录为 artifacts/automation-tasks-accessibility-final 与 automation-tasks-desktop-reminder-final；截图 reminder-notification-preview.png 和 reminder-desktop.png 位于 artifacts/automations。最终构建与严格类型检查通过，无用户模型调用，提醒仅在隔离测试目录运行。

此前中性视觉验证（2026-11-04）：通知、Chat 表面与 Island 交互三个浏览器文件合计 48 项通过、2 项既有圆桌测试跳过；托盘改成随内容收缩后，通知专项 6 项再次通过，覆盖未读、预览、历史、重复归组、清除、任务定位、删除确认、焦点与 600px 窄窗长正文滚动。严格未使用项类型检查和三个变更组件 ESLint 通过；最终 `npm run build:check` 通过，保留既有混合静态／动态导入提示。Note 校验 322 篇、0 错误、17 项既有跨仓链接提示。已逐张检查中文深浅主题托盘、短预览和底缘未读截图，位于 artifacts/island-notification-design；浏览器记录位于 artifacts/island-notification-neutral-final 与 artifacts/island-notification-neutral-sizing。该视觉迭代未运行真实桌面或用户模型，任务编排的数据模型未在该视觉迭代中变更；底缘提示已被本节静默待机替代。

入口初版回归发现刚展开 Chat 就打开卡片删除弹窗时，100ms 输入框延迟聚焦会抢走弹窗焦点，导致 Esc 失效；延迟回调现只在焦点仍停留于 Chat 根节点时聚焦输入框。该版运行通知、Chat 表面和自动化草案路由三个浏览器文件共 18 项通过，另有 Island 交互 35 项通过、2 项既有圆桌测试跳过。严格未使用项类型检查通过；定向 ESLint 为 0 错误、4 项既有中文硬编码提示。Note 校验 0 错误、17 项既有跨仓链接提示。该版胶囊未读点截图和结果保留在 artifacts/automation-notification-entry-verified，点状设计已由上文替代。

胶囊阅读面与 Chat 通知托盘共用 IslandNotificationCenter 和同一历史。Chat 或阅读面打开期间的新通知只进入记录、更新未读，不抢焦点、不自动开钉条，也不改变阅读选择或主动滚动。重复提醒按自动化定义归组，保留最新正文、触发时间、次数和运行定位，每个新 occurrence 仍能提醒。非提醒型运行保持独立记录。历史保留当前渲染会话内最近 50 组，刷新／重启不恢复此通知列表；自动化的耐久运行历史仍由独立账本管理。

实现：islandSpeakQueue 分离展示、已读和清除；useIslandSpeak 在到期时唤醒、暂停时停表；动作保留通知自身的运行／文件定位，避免历史通知误跳当前通知目标。此节取代旧“看过即焚”、单行传话以及 Chat 自动钉条语义；下文相关段落仅保留历史背景。

验证（2026-11-03）：通知队列／内容模型／提醒／伴随布局单测 32 项通过；浏览器通知、Island 手势、Chat 与自动化路由回归 52 项通过，2 项既有圆桌测试跳过。通知专项覆盖预览高度、正文单击、悬停与键盘暂停、当前条已读、显式清除、重复归组、阅读不跳动、Chat 输入与焦点保留、深浅主题和窄窗长正文。正常动效补测通过，关闭后键盘焦点回到通知入口。截图与结果位于 artifacts/island-notifications-verified、artifacts/island-notifications-final 和 artifacts/island-notifications-motion-final。

桌面实测复现并修复了通知阅读面沿用待机悬停呼吸、操作按钮持续缩放的问题。修复后实际等待一分钟调度，正文轻展开、Esc 保留记录、重新打开、查看任务、修改周期和停用均通过断言，截图 artifacts/automations/reminder-notification-preview.png 与 reminder-desktop.png 已检查。整条桌面 case 在最后重启时等待 firstWindow 30 秒超时，故不记录为整项通过，重启恢复仍未完成本轮复验；另一次尝试在到点前出现测试窗口提前关闭。完整记录在 artifacts/island-notifications-desktop-recheck。通知 UI 的本次实现不改主进程启动或运行账本。

最终构建、严格未使用项类型检查、定向 ESLint、双语校验通过。Note 校验为 322 篇、0 结构错误、17 项既有跨仓链接诊断。没有调用用户模型或在用户配置中启用计划；桌面计划在隔离临时目录内创建、停用并清理。

### Chat 单界面展开

双击 Janus 展开普通对话，双击展开面板的背景收起。Island 无模式和权限切换。SuperAgent 按钮打开独立工作区，已有标签的显隐不影响 Island 的手势或发送。显式打开 SuperAgent 会记录下次恢复标签的偏好，手动关闭会取消恢复并保留 Worker 通知订阅。项目权限暂时变化时保留恢复偏好。macOS 有时只送达点击和双击事件，Island 同时识别原生双击与指针手势，每次双击只执行一次。聊天和通知阅读区内的双击交给各自的内容处理。

Island 的普通对话在主进程使用工具允许名单。工具供给和执行均允许读取所附工作区、Note 和绑定备忘录，以及提供提醒和自动化草案。工具权限排除 Worker 分发、计划执行、命令和文件增删改。发送、重试、改写及流式追加沿用同一权限。备忘录文件由面板中的人工操作编辑，读取旧格式时只投影内容。

Island、工具箱和对话输入菜单在捕获阶段处理外部按下和只送达的点击。同一次按下及点击只收起一次。浮层和所属触发器内的操作照常执行。浮层打开时，标题栏留白和 HTML／Office 预览区域把第一次外点交给宿主收起浮层，随后恢复拖窗和预览点击。输入菜单打开期间原生浏览器视图沿用宿主让位规则。Island 的自动化联动仍可随时点外部收起，侧栏持有的会话连接继续有效。

打开 Island 时默认附加当前选中工作区并放到对话项目列表首位，保留历史消息及其他附件；通过打开序号而非持续跟随工作区切换触发，发送前同步补齐本次打开尚未处理的上下文。无工作区时保持无项目对话。Island 发送明确的自动化／定时提醒主题会立即切换自动化侧栏并进入伴随布局，草案 IPC 也走同一入口；首次懒加载完成前保留激活请求。文本识别限定为本地明确模式，不新增模型调用。行为与验收见[自动化界面](../../plugins/automations/automation-platform.md#承载方式与界面)。

自动化侧栏的小眼睛控件可显式定位已有的 SuperAgent 标签，或在无可用标签时唤出 Island。Island 中发起的自动化请求使用自身普通对话。普通打开自动化和从通知查看任务时，侧栏独立显示。Island 联动时与右栏共同避让，宽窗并排、窄窗上下排列，48px 外侧功能按钮列计入占用。右栏通过双层中性细框、标题带与反色眼睛按钮呈现关联。内部编辑保留对话，收起或离开此工具后恢复默认布局，伴随状态仅保留于当前会话。实现与验证归[自动化界面](../../plugins/automations/automation-platform.md#承载方式与界面)。

自动化接缝已接入：Island store 提供一次性 Chat 预填请求，automation 通知投影通过右侧工具区的序号定位请求打开卡片或运行。自动化使用私有后台执行器，宿主统一选择 Island 或桌面通知，不叠加通用 Agent 完成提醒；本片不增加岛内自动化常驻视图。当前范围、持久化通知取舍和验证边界归[自动化专题](../../plugins/automations/automation-platform.md#当前实现与验证)。

2026-11-02 右侧图标交互列：备忘录书本入口从对话输入区移至 Island 外框右侧，顶部对齐、纵向排列；当前仅提供备忘录入口。悬停显示名称，键盘可聚焦和激活，展开后按钮高亮。图标列在两岛之间占独立空间，主岛收起时隐藏；窄窗口预留列宽并沿用上下排列／单面板切换。备忘录仍由当前会话控制绑定，打开关闭不解除绑定。

本次验证：`npx vitest run tests/unit/memo-layout.test.ts` 12 项通过；`npx playwright test tests/e2e/memo-trigger.spec.ts tests/e2e/memo-island.spec.ts --project=island --workers=1 --output=artifacts/island-action-rail-recheck` 9 项通过，新增键盘激活与两岛间距断言后单独复验入口 2 项通过；Island Chat 表面检查 7 项通过。类型检查、三个变更源码文件 ESLint 通过，Note 检查 0 错误、17 项已有外部链接诊断。查看了深色展开及纸面关闭状态截图。浏览器使用 IPC 替身，本次未验证真实 Electron 或模型调用。

2026-11-02 功能岛版：保留中性会话列表和圆角输入区，备忘录恢复为 Chat 右侧功能岛，使用匹配的主题外框与轻量标题栏。打开时主岛向左让位，两岛按视口统一排布，窄窗使用上下排列或单面板切换。关闭恢复主岛位置、保留绑定；显式离开单独操作。上一版主界面右侧工具入口及专用代理已撤回，圆桌不在本次范围。设计归[备忘录](../../knowledge/memo/user-todo-janus.md#备忘录与对话布局)。

前一版右侧工具验证保留在备忘录 Note 的历史尝试记录；不作为本次功能岛验收。

2026-11-02 用户要求先完成 Island 展开改造，再实施[自动化](../../plugins/automations/automation-platform.md)。已实现展开后只保留 Chat，通过内部固定开关隐藏 Monitor、圆桌、插件视图及 Tab 切换入口，保留实现代码供后续整合，隐藏视图不挂载且监控不主动拉取运行记录或生成粒子；外部视图请求不能绕过当前 Chat 单界面约束。后续 JanusX 通过对话串联软件功能，本片不提前建设新的工具协议或自动化调度。

展开外观参考现有通知面，采用主题表面、中性色、轻分隔与紧凑层级。原 Janus 眼睛移动至 Chat 左上角，展开后继续由同一行为调度器驱动，视线轻微下移并正常眨眼。无工作区时，休眠圆点展开为清醒双眼，收起后恢复原形态。即使启用系统的减少动态效果偏好，展开后的双眼也会继续活动。该偏好仍控制外框过渡与折叠态眼睛。会话、消息与输入区延续现有能力，省去底部控制台信息与插件管理入口的重复布局。固定控件、状态与收起拦截已移除，挂载时清理旧持久化值。点外部、Esc 或切换终端按既有协议收起，流式回复继续由会话控制器维护。布局集中于 `15-janus-chat-surface.css`，桌面宽度上限 860px、窄窗自适应，保持单层外框。

验收覆盖直接展开 Chat、无可见 Tab 与固定按钮、旧固定值失效、眼睛可见、发送与收起后回复状态保留、通知入口，以及深浅主题和窄窗口布局。此节为当前展开策略，下文多视图、控制台与固定相关描述保留历史背景，不表示当前入口仍开放；未来重新开放视图时须同步恢复对应回归。

2026-11-02 验证：`npx playwright test tests/e2e/island-interaction.spec.ts tests/e2e/janus-chat-theme.spec.ts tests/e2e/island-chat-surface.spec.ts tests/e2e/chat-conversation-delete.spec.ts --project=island --workers=1 --output=artifacts/island-chat-final`，50 项通过，2 项圆桌展示测试因入口隐藏保留跳过。覆盖真实组件下的通知手势、直接展开、旧固定状态清理、流式收起与会话切换、删除确认、审批按钮边界、模型选择和主题；IPC／模型响应为测试替身，未作真实桌面模型调用或安装包验收。人工检查 1280px 深色与 600px 纸面主题截图，眼睛、输入区和会话侧栏均在面板内。截图位于 `artifacts/island-chat-final/`。严格未使用项类型检查、五个变更源码文件 ESLint、`npm run build:check` 通过；Note 检查为 321 篇、0 结构错误、17 项既有显式链接诊断。构建保留已有混合静态／动态导入提示。工作区通过本地目录链接复用主仓库 node_modules，依赖版本与锁文件未改。

展开收起动效优化（2026-11-02）：Chat 外框宽、高与顶部位置共用 360ms 连续缓动，移除原先宽高错峰；眼睛采用明确的数值定位端点，与外框同步往返，收起后居中。面板淡入 180ms、延后 70ms，正文延后约 100ms 淡入并轻移 5px，收起时快速退场。采用可反向的 CSS transition，不增加关闭计时器或会话状态；通知面与 peek 保留原有编排。减少动态效果时关闭本次新增过渡，内容与外框直接到位。

动效验证：`npx playwright test tests/e2e/island-chat-surface.spec.ts tests/e2e/island-interaction.spec.ts --project=island --workers=1 --grep 'morph|reduced motion|viewport|notification|single activation|double activation|second pointerdown|pulling|pulls' --output=artifacts/island-motion` 中通知手势、布局等 14 项通过；新增断言初次发现边框坐标偏差与误计子组件过渡，修正眼睛居中与断言范围后，以 `npx playwright test tests/e2e/island-chat-surface.spec.ts --project=island --workers=1 --grep 'morph|reduced motion' --output=artifacts/island-motion-recheck` 复验 2 项通过。验证展开中反向收起再打开、最终尺寸与眼睛归位、减少动态效果无残留过渡。本片只修改 CSS、浏览器测试与本文，未另跑生产构建或真实桌面测试。

按设计稿三个 scenario 对齐，零结构改动、纯表达层：

**S1 运行态**：Island 的历史 running 皮肤仍由 `01-janus-foundation.css` 定义，当前项目进程状态由独立运行指示器表达。运行入口与指示器现行设计见[顶栏运行入口与紧凑运行指示器](../../workspace/projects/run-orb-budding.md)：常态为缓慢伸缩的紧凑刻度组，出现时展开、退出时收拢淡出，并适配减少动态效果；无常驻项目名称、旋转轨道或子芽；Island 长按蓄力、Snap 回弹与涟漪已移除。

**S2 一级展开**（`08-janus-peek-capsule.css`）：胶囊本体脱离岛体皮肤继承，改为毛玻璃——`rgba(22,22,27,.82)` 半透底 + `backdrop-filter: blur(20px)` + 24px 圆角 + 深投影，白字在繁杂工作区上方可读；double 档 74→76px；内容入场换非对称形变（scaleX(.85) scaleY(.8)）；排版升档（kicker 9.5/1.5、title 13.5 w700、subtitle 10.5、meta 9/.5，meta 隐藏断点 900→700）。LED 重做：7px + `::after` 光晕（inset -4px blur 3px inherit），success 定稿翡翠绿 `#00ff88`、attention 亮橙 `#ff9159` 带缩放呼吸（1.15 双相位）、info 亮灰 `#a1a1a6`。

**S3 通知面**：托盘 350px/最高 360/radius 16/blur 24/`capsule-tray-in` 位移+缩放入场；通知行加 `data-severity` 左缘 3px 细线（failed 红/attention 橙/success 绿，默认灰 .3 hover 提亮）+ 中性悬停（白 .03 底+阴影，弃橙色 tint）；行排版升档（title 12.5 w700 #f8f9fa 等）。徽标 24px 高、pop 单次 1.22 带光晕。钉条 banner 由药丸改 12px 玻璃条：橙 tint 边框/渐变底/blur 16/`translateY(-8px) scaleY(.9)` 入场。任务型微进度条：`IslandNotification` 新增可选 `progress` 字段，`maintenanceNotification` 两个分支均携带 `task.progress`，托盘行 subtitle 下方渲染 2px 橙渐变进度条（`capsule-progress-pulse` 脉动），其余通知源不带该字段零影响。行动按钮 hover 增加上浮 1px。

reduced-motion：新增光环/进度条/托盘入场动画全部纳入 0.01ms 降级。

**修订（同日，用户驱动）**：二级通知面去橙收敛——① 徽标（提醒交互控件）弃橙描边/橙底/橙字，改灰系（边 `rgba(255,255,255,.12)`、底 `.04`、字 `#9fa0a6`，hover/active 同步灰化，pop 光晕改中性白）；② 徽标、托盘行、钉条内的 LED 光球一律去光晕（`::after` display:none），光晕保留给一级胶囊 LED 独享；③ 托盘行左缘 severity 灯条 3px → 2px。托盘行动按钮与清除按钮维持 hifi 既有配色未动。

### 灵动岛一级展开重设计为通用通知胶囊
**A. 通用通知模型**：`src/renderer/src/components/janus/islandNotifications.ts` 是纯内容模型层（可单测）。`IslandNotification { id, kind, severity, copy, actions, createdAt }`，kind 封闭集（knowledge/product/maintenance/agent），action 为纯 id 描述符（open-knowledge/open-product/open-blueprint/open-maintenance），执行绑定在渲染层。`assembleNotifications` 按 severity rank（failed > attention > success > info）降序、同秩按 createdAt 降序、同秩同刻保持插入序稳定排序，并按内容寻址 id 去重。三个投影函数（`knowledgeNotification/productNotification/maintenanceNotification`）从既有 props 派生通知，`capsuleTier` 决定胶囊档位，`mayAutoBanner` 决定二级到达行为。id 内容寻址（`knowledge:{requestId}` / `product:{relPath}`）保证新内容天然重新上台。

**B. 一级展开视觉与动效（iPhone 灵动岛式，黑橙灰调）**：保留胶囊形态与三态宿主 morph 骨架，内部重构为 `.janus-capsule-*` 结构——背景不覆盖，直接继承 `.janus-island` 的近黑皮肤渐变（`#161619 → #08080a`，与二级展开同底），调色以黑橙灰为主：kicker 橙（`#ff9159`）、title 近白（`#f4f4f5`）、subtitle/meta 灰（`#a1a1a1`/`#737373`）、LED 语义色映射到同谱系（info=灰、success=橙 `#ff7830`、attention=橙呼吸、failed=红呼吸）、宽度 `min(380px, calc(100vw - 48px))` 自适应、圆角保持 28px。CSS 落新文件 `styles/08-janus-peek-capsule.css`（编号缺 08 正好补位），并删除 01/02/07 中随旧 sigil/copy/statusline DOM 退役的死规则。动效：宽高同时形变 0.38s 换用 §7.1 弹性回弹曲线（overshoot），内容层延迟 70ms 后 `scale(0.85) → 1` + 淡入 0.24s 同曲线（内容从胶囊里长出来），内容按通知 id 作 React key 使变更重放入场动画，收起反向由既有 stage 过渡承接；`prefers-reduced-motion` 降级为 0.01ms。

**C. 一级展开两档形态**（`data-capsule-tier` 驱动同一胶囊的身高）：single ~48px（LED + kicker + title + mono meta）、double ~74px（加 subtitle 或空态副行）。一级展开**不承载任何跳转 action**——单击语义维持收起，无按钮、无 hover 显现行动区（评审后简化决策：唤出工作台的入口在二级托盘/banner，一级保持纯通知展示）。空态舱（无任何通知时单击）：kicker `JANUS` + "一切就绪" + 灰色副行提示，double 档。

**D. 二级展开通知面**（徽标 + 托盘 + 钉条三层，与一级同调的黑橙灰：近黑底 `rgba(8,8,10,.92–.96)`、橙 kicker/徽标/行动按钮（与 `.janus-expanded-action-button` 同源）、灰副文；均在 `JanusIslandExpandedShell.tsx`）：

- **托盘**：topbar 右侧通知徽标（LED + 计数，count=0 不渲染），点击展开 340px 玻璃托盘；行 = LED + kicker + 相对时间（复用 `formatRunAge`）+ title + mono subtitle + action 药丸；新行 `message-in` 入场；"全部清除"将当前 id 批量记入 `clearedIds`。
- **钉条 banner**：peek→expanded 携带的通知（T1）与 attention/failed 新到达（T2）钉在 topbar 与 body 之间成 banner 细条，action 执行或 ✕ 关闭才撤；替代旧 `hideKnowledgePeek` 的丢通知行为。
- **到达规则**：`info/success` 仅徽标脉冲（0.9s pop 动画 ×2）；`attention/failed` 额外自动亮 banner；永不自动打开托盘；ESC 优先关托盘再收岛。
- **收起双向连续性**：expanded 收起后未消费通知仍由活跃 props 派生，下次单击 peek 重现（TTL 由 Titlebar 既有 timeout 机制接管）。
- **桌面 Toast 分工**：岛在场（peek/expanded）→ 岛内各形态；岛不在场 → 桌面 Toast 兜底（既有 Toast 链路未动，分工语义由岛内呈现的排他性保证）。

**E. 交互规则**：peek 态胶囊单击维持收起（`single-activate`），胶囊内无任何可点元素；产物/知识等跳转入口只存在于二级托盘与 banner 的 action 按钮，执行后按 kind 分流（产物走 Titlebar `openProductFile` 自带消费+收拢，其余 `setActiveWorkbench` + `onDismiss` 让位）；TTL 维持 4.2s（Titlebar 既有 timeout 接管）。产物到达可打断知识 peek：`product-notice` 自 `collapsed` 与 `peek` 两态均可上台（`shouldPresentProductNotice` 同步含 peek），胶囊内容切到产物、知识隐藏、TTL 重新计时；`expanded` 态维持仅徽标脉冲不变。

**E+. 产物通知粘滞化（同日修订，用户驱动）**：产物通知从「TTL 即焚」改为「点击消费」——4.2s TTL 只收起胶囊（控制器动作由 `product-consume` 更名 `product-expire`，语义仅为 peek→collapsed），`productNotice` 在 store 中保持 alive 直到被点击打开（`openProductFile` 内 `consumeProductNotice`）、被更新产物覆盖、或工作区清理。配套三件事：① 单击意图收敛为纯函数 `getSingleActivationIntent`（`islandInteraction.ts`）：产物 alive 且知识面未在场时，collapsed 与 peek 两态单击岛都直接在右侧打开产物工作区（collapsed 单击不再只是 replay 知识），expanded 不劫持；知识面（召回结果/空态舱）在场时单击维持收起语义——胶囊顶层同步让位（JanusIsland 拆分 `capsuleNotifications`，知识面在场时产物通知退出胶囊排序但保留在托盘/banner），保证「显示什么点开什么」。② Titlebar 以 `presentedProductNoticeIdRef` 按 id（relPath 内容寻址）去重上台，避免粘滞通知在每次岛收起后被 effect 重新顶起造成 peek 永动；通知被消费（id 变 null）时重置，允许后续新产物重新上台。③ collapsed 态 aria-label 同步：胶囊顶层为产物时播报 `openProductPreview`，与单击直达一致。双击进 expanded 与 ESC 仍消费通知（进监控即有产物分区入口，通知使命完成）。

状态机（`islandController.ts`）与 Titlebar 派发协议未动——通知模型是 Island 渲染层的投影，控制器状态机保持原测覆盖。

## Alternatives considered

- 运行态光环同时挂 peek/expanded——否决：expanded 面板是主控台容器，旋转环喧宾夺主，设计稿的 ring 只演示在折叠胶囊上。
- LED success 维持橙（旧 Note 的黑橙灰调色决策）——否决：本次以设计稿定稿为准，success 归入"完成=翡翠绿"语义（与 running 同谱系），attention/failed 保留橙/红语义通道。
- 微进度条做成通用 `progress` 通知协议——本次只给 maintenance 投影携带，其他通知源没有进度语义；等第二个任务型通知源出现再抽象。

### 灵动岛一级展开重设计为通用通知胶囊
- **保留现有 peek 结构，仅换 CSS 皮肤**——最强理由是改动最小。否决驱动是三条硬编码 if-else 链不解决，每加一种通知仍要改 `JanusIsland.tsx`；视觉重做和模型抽象是同一刀。
- **复用桌面 Toast 栈做岛内通知（同一 store 双渲染）**——最强理由是零新增模型。否决驱动是 Toast 生命周期（右上角栈、自动消失、无 action 模型）与胶囊语义（栈顶单条、TTL 可常驻、可点击直达工作台）不匹配。
- **通知面板嵌入 monitor 右列（与产物/运行时面板并列）**——最强理由是复用面板栅格。否决驱动是仅 monitor 视图可见，chat/roundtable 下通知不可达；topbar 层托盘对三视图通用。
- **神眼微缩保留在 peek + LED 共存**——最强理由是保签名。否决驱动是神眼发光色承载 mode 语义、LED 承载 severity 语义，合并会打断 mode 色读取通道；微缩神眼在 48–96px 高度内辨识度不足。
- **Do nothing**——风格割裂永久存在，产物/知识之外每个新通知源都放大 `JanusIsland.tsx` 的耦合，空态死路损害单击手势的可发现性。

## Consequences

改动集中在两个 CSS 文件 + `islandNotifications.ts`（可选字段）+ `JanusIslandExpandedShell.tsx`（data-severity/进度条渲染），无状态机与交互回归面。获得：运行态"量子流光"识别度、peek 毛玻璃质感、托盘卡片级 severity 可扫读性与任务进度无感呈现。代价：peek 背景改为半透毛玻璃后，旧 Note「背景继承岛体皮肤」的决策作废（以设计稿为准）；01-janus-foundation.css 的历史中文注释本身是乱码字节，本次新增注释一律用英文避免再踩编码坑。

### 灵动岛一级展开重设计为通用通知胶囊
新增 `islandNotifications.ts` 模型层 + `08-janus-peek-capsule.css` + `tests/unit/janus/island-notifications.test.ts`（10 测试）；`JanusIsland.tsx` 退役三条文案链改为订阅投影栈顶并新增托盘/banner/pulse 状态；`JanusIslandExpandedShell.tsx` 新增徽标/托盘/banner 三块渲染与对应 props；01/02/07 的旧 peek 样式随之删除；i18n 双语新增 `janus:island.capsule.*` 键组并重生成 `types.ts`。获得：新增通知源只需在 `islandNotifications.ts` 加一个投影函数并入列 `assembleNotifications`，Island 组件零改动；一级/二级共用同一套令牌，读作同一系统的两级。LED 后续扁平化：移除光晕伪元素与 box-shadow 发光，语义色与呼吸动效（缩放+透明度）保留，小尺寸下可读性优先于辉光质感。

代价与边界：一级展开移除全部跳转 action 后，`IslandNotification.actions` 仅由二级托盘/banner 消费，模型字段保留以保证两层共用同一数据形状；若未来一级需要恢复轻量直达，恢复 hover 显现按钮即可（行动钮基类样式已在托盘侧验证）。知识"无相关召回"特化空态暂以通用空态舱替代——`receiveKnowledgeTrace` 本就只上台 eligible 命中，零命中 trace 不留存，特化空态需先让空 trace 上台（重访信号：产品需要区分"没查"与"查了没有"时）。通知列表由活跃 props 派生而非累积 store，跨会话历史不存在（托盘"全部清除"只作用于当次会话 id）；`clearedIds` 只在组件生命周期内持久，岛卸载后清空。桌面 Toast 链路本次未加 `isIslandPresenting` 守卫——当前桌面 Toast 与岛通知的事件源无重叠（Toast 走 agent 完成事件，岛走知识/产物/维护），双发风险未兑现；两链路事件源出现交集时须先落守卫（明确的重访信号）。E+ 修订的代价：粘滞通知存活期间，expanded 顶栏 statusText 持续显示 `PRODUCT // OPEN PREVIEW`（提示可点击直达，可接受）；同文件重复落盘不重复提醒（id 内容寻址），产物重开需经监控分区或新产物上台。`main/office` 命名与 `product:` 通道拆分沿用产物工作区 Note 的既定重访信号，本次未触碰。
