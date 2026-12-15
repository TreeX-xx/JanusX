---
{
  "schema": "harness-note/2",
  "id": "8898f65e-ec54-46d7-9f12-5937db991221",
  "kind": "decision",
  "lifecycle": "implemented",
  "created": "2026-10-19",
  "updated": "2026-12-12T13:57:48.257Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/7dc80fca-946c-43a9-af33-9678cb667737"
}
---

# 文件编辑窗口与预览体验

[统一文件窗口](unified-file-window.md)负责内嵌和浮窗之间的路由。本文说明查看器与编辑体验。

## Problem

双击文件自动进入 Git 差异视图，Markdown 编辑区受红绿变更块干扰；关闭采用系统弹窗，且保存 IPC 返回错误仍可能被当作成功；双栏 Markdown 未联动。HTML 的窄 iframe 视口裁切固定画布，srcDoc 缺少本地资源基址；Markdown 内嵌的 picture/source 等 HTML 图片结构无法正常预览。

## Decision

内嵌面板与独立浮窗的“更多文件操作”提供当前标签的“复制绝对路径”和“在资源管理器中显示”。复制直接使用文件身份中的绝对路径并显示成功提示；定位通过独立的 file:reveal IPC 传递当前标签的绝对路径，由主进程校验本机绝对路径、文件存在及调用 frame，再交给系统资源管理器选中文件。它不依赖标签显示路径或窗口初始工作区，支持工作区外文件、Windows 大小写／分隔符差异与 UNC 路径；文件树自身的工作区边界校验保持不变。操作不依赖文件可编辑性，二进制等只读预览也可使用；失败在窗口内显示具体错误原因并可重试，切换标签清除旧提示。远端文件复制其远端绝对路径，根据当前文件身份禁用本机资源管理器入口。

2026-11-05 路径操作验证：`editor-preview.spec.ts` 新增 3 项浏览器行为测试通过，覆盖两种宿主、当前标签切换、360px 窄窗、中文与空格文件名、只读二进制预览及失败重试。剪贴板与文件树 IPC 使用 fixture 记录调用参数；未实测系统资源管理器弹出。`npm run typecheck`、触达组件 ESLint、`npm run i18n:check` 与 `npm run check:notes` 通过；Note 校验保留 17 条既有外部链接诊断。

文件窗口定位为 ADE 中的当前文件阅读与轻量编辑界面。代码定位保留 Ctrl/Cmd+F 文件内搜索，移除定义／引用／符号导航、F12 跳转及设置中的语言服务区。clangd 安装、探测、IPC 和进程管理，以及 TS/JS 工作区源码预加载均已移除；Monaco 内置定义、引用和符号提供器关闭，语法高亮、编辑保存、差异对比与文件视图状态继续保留。

轻量模式下，JavaScript、TypeScript 及其 JSX、TSX 文件复用 Monaco 的语法高亮规则。打开文件时跳过编译器，编辑途中开启会释放已经启动的语言服务，暂停智能补全、悬停提示和实时检查。切换时在同一个文本模型上替换语言，保留草稿、撤销记录和差异视图。关闭轻量模式后恢复原有语言服务。[编辑器运行时](../../../../src/renderer/src/lib/monaco-runtime.ts) · [内存实测](../long-session-performance.md#轻量模式)

文件树单击 HTML/HTM 在内置浏览器阅读。打开后，未固定的文件面板自动收起；其他文件双击按当前编辑宿主打开。代码、Markdown 和 HTML 源码默认使用普通 Monaco 编辑器；独立窗口的“与 HEAD 比较”按钮才读取 Git 基线并切换 DiffEditor。没有可用基线时提示原因并继续普通编辑，不阻塞文件打开。退出比较保留草稿、光标和滚动状态；基线按需读取，不沿用长期缓存。

独立窗口、内嵌面板和标签关闭共用三选项保存弹窗，采用应用主题、中英文文案、文件相对路径列表和键盘焦点约束。取消保留编辑；不保存关闭目标；保存并关闭逐一保存目标文件，失败则保留弹窗和草稿，允许重试。主进程拦截原生窗口 close，向对应 renderer 发请求，收到该窗口确认后才关闭，避免 beforeunload 引发系统卸载确认。嵌入主工作区时传递草稿后确认关闭源窗口。

保存必须检查 IPC 的 success/error，不能只判断 Promise 是否兑现。写入期间发生的新编辑仍标记为 dirty，关闭流程会再次检查。强制销毁窗口与整个应用的现有关闭机制不属于本次窗口关闭确认的扩展范围。

内嵌与浮窗的 Markdown 正文、PDF 阅读区和 HTML 预览外层都使用公共 `ScrollArea`。水平文件标签条通过组件显式隐藏滑块。普通代码编辑与差异视图使用 `MonacoScrollArea` 提供的滚动配置，尺寸测量和各交互状态由公共 UI 包管理。

Markdown 双栏默认开启左侧带动右侧的同步滚动，可手动关闭。专用 rehype 插件为顶层块保留源码行号，结合 Monaco 实际行位置和预览块位置插值；首尾对齐，图片加载、编辑内容和分栏尺寸改变后重新测量。只使用整篇高度比例会在大图、表格和代码块处漂移，因此不采用。当前为单向同步，顶层长列表或长代码块内部采用插值，没有逐行渲染位置映射。

文件与产物 Markdown 预览按 raw HTML → sanitize → 图片 URL 校验 → 源码块标记（编辑窗口）的顺序处理，支持 picture/source/img、srcset、尺寸和 details/summary。图片支持远程及本地资源，媒体查询中的明暗分支跟随应用主题；保留作者 URL，不替作者改写 theme 查询参数。外部 HTTP(S) 链接通过系统浏览器打开。脚本、事件属性、style 和 iframe 等不进入 Markdown 预览，聊天区不因此开放 raw HTML。

HTML 共用 HtmlPreviewFrame，默认 1280×800 虚拟视口与适合窗口缩放，可选桌面／移动尺寸、响应式模式、50%–150% 和刷新。固定视口在父容器中缩放；100% 等实际比例允许外层双向滚动，长文仍由 iframe 内部按原页面规则滚动。响应式模式采用实际面板尺寸，不改写文档 overflow。

主进程提供 127.0.0.1 随机端口的只读资源服务，以随机 capability 和 renderer 所属租约限定工作区。HTML 草稿内存更新，CSS、模块脚本、CSS 内图片及 fetch 等保留浏览器原生相对路径解析；根相对路径通过同源 Referer 归入租约。只读 GET/HEAD，限制文件类型和 64 MiB 大小，真实路径检查拒绝工作区外资源；关闭预览或销毁窗口释放租约。HTTP iframe 与应用来源隔离，不提供 preload。建立租约期间显示加载提示，避免先运行 srcDoc 再运行 HTTP 页面；服务不可用时回退有限媒体解析，并移除 allow-same-origin 保持脚本隔离。

HTML 浏览器标签按磁盘版本加载，刷新会重新读取文件。工作区内和远端页面沿用只读 HTTP 服务；本机工作区外页面或本地服务启动失败时使用 Chromium 的文件 URL，可加载同目录样式、脚本和媒体。浏览器工具栏的“编辑预览”打开同一文件的双栏并保留已有草稿。独立本机文件在此模式以文件所在目录解析资源，编辑会话仍属于打开来源的工作区。直接进入编辑器的工作区外文件可以在状态条选择使用所在目录。

预览创建失败后刷新会用最新草稿重新建立会话。草稿同步失败时显示上一次成功的预览并提示重试。切换固定与响应式视口、缩放和操作菜单均复用已加载的 iframe，保留页面交互状态。

## 大型本机文本与HTML（2026-11-14）

用户打开约3.64 MiB的自包含HTML时遇到“File exceeds 1048576 bytes”。原因是file:read调用JanusWorkspaceFs.readText时没有传入上限，提前套用了底层默认1 MiB；HTML资源服务原先的32 MiB额度尚未生效。按用户继续放宽大型HTML的要求，当前HTML／HTM本机读取与保存上限为64 MiB，普通文本为32 MiB，均按UTF-8字节计。共享editorTextByteLimit根据扩展名分级，版本化保存的基线读取采用同一额度，超额写入在调用写入器前拒绝；冲突保护继续生效。HTML资源服务同步使用64 MiB，打开、更新及资源响应保持一致。

该额度用于本机编辑与HTML资源服务；远端文件继续服从各自运行时上限。闭合文件缓存仍限每项约2 MiB、总量16 MiB和128项，较大文件关闭后不额外缓存。当前仍全文读取和传输，64 MiB是允许打开的额度，不是流畅度保证；更大HTML适合另行实现磁盘直出预览与按需源码，而非持续扩大整篇IPC载荷。

验证：workspace-ipc-contract、plugin-document-editing、html-preview-server、editor-cache共36项通过，覆盖完整读取、64 MiB边界、普通文本32 MiB边界、UTF-8字节计数、较大HTML基线的版本保存及外部冲突、超额拒绝、超过32 MiB的HTTP完整响应与缓存策略。严格unused类型检查、触达生产源码ESLint与应用构建通过。editor-window-tabs的真实Electron专项使用约33 MiB HTML，读取、本地CSS／模块／图片、未保存修改预览、主题／窗口尺寸及租约释放通过，耗时约21.4秒；这不是长期性能压测。日志与截图在artifacts/editor-large-html-build.log、artifacts/editor-large-html-desktop.log及artifacts/editor-large-html-desktop。未替换正在运行的旧安装版。

## PDF 阅读预览

文件窗口将 `.pdf` 分流为独立只读类型，内嵌面板与浮窗共用按需加载的 PdfViewer。PDF.js 6.5.438 继续使用成套的 legacy core、viewer 与 Worker。切换缩放时保留当前页，避免 PDF.js 根据缩放后的可见区域跳回前一页并覆盖已保存的位置。桌面与浏览器分别验证 PDF 渲染。沿用有界二进制读取 IPC，单文件上限 16 MiB；PDF 不进入文本编辑、插件文档查看器或文本保存，包括 Ctrl+S。

阅读器支持连续滚动、前后页与页码跳转、25%–400% 缩放、适应宽度／整页和可选择的文字层。页面由 PDF.js 渲染队列按需绘制，每张画布限制为 8M 像素；标签切换、内嵌／浮窗迁移保留当前页和缩放，组件关闭时取消加载并销毁文档。加密文件可输入密码、错误后重试；密码仅用于当前加载，不保存到会话。损坏文件显示错误，不回退文本编辑。

Worker、CMap、标准字体及 WASM 随 renderer 构建分发，无 CDN 依赖。应用工具栏跟随主题，页面保留文档自身颜色。当前不启用 PDF 脚本、注释交互、表单编辑或链接导航，不提供 OCR、全文搜索或批注保存。选择库内分页查看器的收益是复用文字层与页面缓存；代价是增加离线资源与兼容版本维护。超过 16 MiB 或持续出现大文档内存需求时，应另行评估分段读取，避免放大 Base64 和会话迁移载荷。

打包排除 PDF.js 可选的 `@napi-rs/canvas` 及平台 Skia 包，包含嵌套副本；预览仅在 Chromium renderer 使用浏览器 Canvas，当前主进程没有 Node PDF 渲染入口。保留 pdfjs-dist 声明元数据与已构建的查看器、Worker、CMap、字体和 WASM。`check-packaged-runtime.mjs` 对可选 Canvas 后端作明确依赖例外，并检查这些浏览器资源确实存在；原有体积上限不变。若以后引入主进程 PDF 渲染，必须重新评估此排除，不能沿用当前例外。

2026-11-02 重打 `release/11-2` 时，首包载荷为 274.2 MiB，超出 260 MiB 上限；排除两份未使用的原生 Canvas 后降至 202.1 MiB，unpacked 为 12.3 MiB、便携包为 140.1 MiB。包内 449 个 `out` 文件与本次构建逐一一致，更新清单校验通过。`JANUS_PDF_TEST_EXE=release/11-2/win-unpacked/JanusX.exe` 配合 `npx playwright test tests/e2e/pdf-preview-desktop.spec.ts --config playwright.desktop.config.ts --workers=1 --timeout=90000` 的实际打包程序测试通过，覆盖离线内嵌预览、翻页、浮窗与页码迁移；可选 executablePath 不改变默认源码构建测试入口。

验证（2026-11-02）：`vitest run tests/unit/pdf-editor.test.ts tests/unit/editor-cache.test.ts tests/unit/file-classification.test.ts` 共 29 项通过。`pdf-preview.spec.ts` 3 项通过，覆盖真实多页 PDF 的文字层、按需画布、翻页／缩放、切换标签恢复、窄窗、只读保存、损坏文件与加密文件密码重试；`image-preview.spec.ts` 图片回归通过。初次加载 legacy 依赖时 Vite 重优化触发导航，用例复跑通过。`pdf-preview-desktop.spec.ts` 在 `artifacts/build-check/main/index.js` 的真实 Electron、隔离配置目录及禁止页面 HTTP(S) 的条件下通过，覆盖本地读取、内嵌与浮窗和页码迁移。主 Agent 查看窄窗与桌面截图。类型检查、相关组件 ESLint、双语键检查及生产构建通过；未执行安装包分发、其他操作系统、中文字体专项或全库 verify。

重打包后，`node scripts/check-packaged-runtime.mjs --portable --release-dir release/11-2` 通过，包含仓库外临时目录中的 unpacked、portable payload 和 portable stub 检查，模块图、模型适配器导入、renderer／preload 及原生 GPU 启动均通过。打包排除同步检查通过。

本次 Note 校验为 321 篇、0 errors，保留 17 条既有外部链接诊断。主题 CSS 生成检查通过；主题审计仍有 6 条来自既有 ConversationAttachment、ConversationImages、ConversationStartupPanel 工作区改动的诊断，PDF 样式无剩余诊断，未将这些组件改动纳入本次提交。

## STL 模型预览

右侧文件预览与浮窗共用按需加载的只读 STL 查看器，支持 ASCII 和二进制文件。模型加载后自动适应画布，可旋转、缩放、平移和重置视角。解析在 Web Worker 中运行，Three.js 与 Worker 随 renderer 构建分发。画布随面板尺寸调整，交互时按需绘制，收起后停止绘制。关闭或切换标签时释放 GPU 资源。

本机 STL 通过独立 IPC 读取原始字节，上限为 64 MiB。远程工作区复用运行时的二进制读取，上限为 32 MiB。主进程在读取前检查大小，查看器按需读取，文件会话仅保留元数据。STL 读入后仍需完整解析并向 GPU 上传网格，因此保留上限以控制内存占用。若需支持超过上限的模型，应先评估分块读取和网格简化。

桌面验证使用约 50 MiB、1,048,576 个三角面的二进制 STL，覆盖右侧预览、拖动旋转、重置视角和浮窗。另验证 ASCII STL、损坏文件、超额提示，以及模拟远程工作区的 17 MiB 读取。

## Alternatives considered

仅隐藏导航按钮仍需维护语言服务安装、协议、进程与工程索引，不符合轻量预览定位，因此连同底层链路移除。代价是文件窗口不再提供代码语义导航，需要完整工程导航时交由外部 IDE；只有出现明确且持续的使用需求时才重新评估。升级不删除用户系统中的 clangd，也不主动清理旧版托管下载目录。

保留自动 Diff 并减淡颜色无法恢复普通编辑的空间与行文连续性；隐藏 Diff 高亮还会掩盖实际模式。系统保存弹窗可减少组件代码，但不能满足应用主题一致和失败留窗的交互。仅靠 beforeunload 会进入浏览器卸载确认流程，因此使用主进程关闭请求与 renderer 确认的握手。

仅增加滚动条不能恢复原页面 overflow:hidden 裁掉的内容；统一覆盖 overflow 会改变布局。全量把 CSS／脚本内 URL 重写为 data URL 难以保留模块导入与 fetch 语义，因此 HTML 使用只读 HTTP 来源，Markdown 的图片继续沿用轻量二进制读取。Markdown 直接放开全部 HTML 会使文档干扰应用，故解析后保留安全标签和属性。

## Consequences

文件打开不再等待 Git 基线，差异视图成为显式选择；关闭与保存结果可被行为测试覆盖。滚动同步需要维护源码块到 DOM 的对应关系，每次滚动帧按当前几何位置计算，长文性能或块内精度不足时再考虑缓存锚点和更细映射。完整应用退出与强制销毁仍遵循现有机制。

## HTML 对照诊断

`html-preview-diagnostics.spec.ts` 已由诊断断言改为目标行为验收，覆盖响应式页面、固定画布、overflow:hidden 画布、外部资源、草稿刷新、脚本开关、租约释放及 srcDoc 降级隔离。

1100×760 窗口的默认双栏 iframe 实测约 549×655。响应式 100vw/100vh 样例完整显示；1000×700 固定画布在浏览器中完整显示，在双栏中同时产生横纵溢出。原始页面给 html/body 设置 overflow:hidden 时，超出部分被页面裁切，单独添加 iframe 滚动条不能恢复。样例中未发现 iframe 越出父容器边界。

原 srcDoc 中相对 theme.css 和 page.js 因基址不同未加载，现由资源服务修复，详见 [本地资源解析](./markdown-preview-local-assets.md)。适合窗口只保证所选视口完整显示；超过视口的长页面或比 1920×1080 更大的固定画布仍受原页面布局规则约束，可按页面选择视口和缩放。需要 Node／开发服务器、服务端路由或构建的项目不由静态预览执行。

## 验证

语言服务移除验证（2026-10-24）：`editor-find`、`editor-tabs`、`editor-cache`、`workspace-ipc-contract`、`app-shutdown` 和 `workspace-runtime-files` 共 47 项单测通过。真实 Electron 的定义导航移除、文件内搜索控件、标签复用、保存关闭和 HTML 草稿预览共 5 项通过；导航用例修正搜索输入的填充方式后单独复测通过。WSL 中的 Office 扫描专项通过，源码扫描模式被拒绝。严格 unused 类型检查、应用构建、中英文文案检查和触及源码 ESLint 通过。全库 Note 校验仍有本次未修改文件中的 3 项错误：`entrance-choreography.md` 缺少 AC 且 updated 早于 created，`island-behavior-system.md` 缺少 Evidence；外部链接诊断保持未解析。未运行全库 verify。

通用设置浏览器回归 `theme-settings.spec.ts` 6/6 通过，覆盖 1100／480／320px 布局、主题切换与保存失败恢复，并确认语言服务和 clangd 入口均已移除。

### 原有预览功能验证（历史记录）

`npx vitest run tests/unit/html-preview-server.test.ts tests/unit/markdown-preview-html.test.ts tests/unit/local-asset-resolver.test.ts tests/unit/markdown-scroll.test.ts tests/unit/editor-tabs.test.ts tests/unit/editor-window-manager.test.ts tests/unit/editor-viewed-ipc.test.ts tests/unit/editor-find.test.ts`：42/42 通过，包含真实 HTTP 服务的租约、草稿、相对资源和路径边界。

Playwright 的 `editor-preview.spec.ts`、`html-preview-diagnostics.spec.ts`、`markdown-preview-html.spec.ts`、`product-preview.spec.ts`（island，单 worker）：13/13 通过，包含默认编辑、差异与草稿保留、自定义关闭确认、Markdown 块对齐、HTML 视口与缩放、资源加载与释放、降级脚本隔离、Markdown picture 主题切换和本地 srcset。截图保存在 `artifacts/html-markdown-verified/`，已人工检查固定画布完整显示与 Markdown 图片布局。Star History 远程接口使用确定性 SVG 测试替身，未将外部服务可用性计入验收。

`editor-window-tabs.spec.ts` 与 `editor-find-widget.spec.ts`（desktop，单 worker）：4/4 通过，覆盖原生关闭、真实写盘、失败留窗、不保存、标签复用、紧凑查找控件，以及真实 HTTP iframe 的 CSS、嵌套模块、根相对 fetch、图片、preload 隔离、草稿刷新和租约释放，证据保存在 `artifacts/html-editor-desktop/`。`npm run typecheck`、`npm run build:app`、触及源码的 ESLint 和 `npm run i18n:check` 通过；`npm run check:notes` 验证 322 篇 harness Notes，0 错误，保留 17 条既有外部链接诊断。未执行整个仓库的 verify。

## WebM 视频预览

内嵌面板与独立浮窗共用[视频查看器](../../../../src/renderer/src/components/viewers/VideoViewer.tsx)。打开 `.webm` 时只读取文件信息，播放器按需请求视频。播放由用户启动，切换标签或窗口后保留播放位置，返回时保持暂停。视频只读，无法解码时提示检查文件或编码。

主进程的[预览服务](../../../../src/main/preview/html-preview-server.ts)为每次打开生成仅指向该文件的临时地址。关闭查看器或销毁窗口会释放地址和文件句柄。[WebM 读取逻辑](../../../../src/main/preview/webm.ts)按字节范围响应拖动进度条产生的请求。本机文件分段读取，远程工作区受 `fs.binary` 的 32 MiB 上限约束，每次打开只传输一次。HTML 页面引用的 WebM 也支持定位，仍遵守页面原有的目录与大小限制。
