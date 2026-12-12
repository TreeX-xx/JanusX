---
{
  "schema": "harness-note/2",
  "id": "b1f1f77c-5233-470b-a3fb-b60f044c47e3",
  "kind": "requirement",
  "lifecycle": "accepted",
  "created": "2026-10-23",
  "updated": "2026-12-12T05:24:58.732Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/44aca046-ed94-41d7-87fc-631b74777cc8"
}
---

# 预览选元素 → AI 按元素改（element picker to AI edit）

## Expected behavior

在内置浏览器或 HTML 预览工具栏点「选择元素」，悬停可查看高亮，单击把元素引用追加到工作台当前选中会话的草稿，按 Esc 取消。工具栏旁的下拉显示接收会话。改选另一个会话只对本次点选生效。原有草稿保留，用户补充要求后手动发送。弹出的浏览器和独立编辑器共用工作台的目标会话。没有可接收的当前会话时，可从下拉选择。

内置浏览器使用 Chromium 原生元素检查器选取当前可见的普通标签页节点。HTML 预览在对应 iframe 的隔离执行环境中临时接收指针事件，支持本地预览服务和 `srcDoc` 回退。两条路径都传递元素文字、CSS 选择器、祖先标识、限长 HTML 片段、计算后样式和屏幕位置。选取时截取含高亮的局部图像，预览缩放计入位置和裁剪。截图不可用时，元素描述中标明状态。实现入口分别见[浏览器视图](../browser-surface.md)和[文件编辑器](../../files/file-editor-experience.md)。

原生 Janus 和六种本地终端会话使用同一引用格式，在正文中展开元素描述，并提供本地元数据文件。Codex 和 Antigravity CLI 支持将截图作为图片输入，其他会话获得截图文件路径。工作台在开始选取时锁定接收会话，目标在操作中关闭时提示投递失败。

AI 可以结合元素描述和用户指令在工作区查找、修改源码，用户刷新原标签或预览即可查看结果。静态 HTML 能与原始文档树匹配时，编辑器会在 Monaco 标出对应源码。运行时框架组件的文件及行号映射留待后续。

## Boundary

- 普通浏览器页和 HTML 预览由用户主动发起选取。服务页面不提供入口，代理正在控制标签页时该控件停用。
- HTML 预览沿用现有 iframe 沙箱和脚本开关。选取结束后撤下拦截点击的临时层和监听器。预览已导航到其他文档时需要回到原文件再选。
- 跨域子框架、Shadow DOM 和 canvas 内部绘制对象的覆盖有限。无法匹配静态源码的节点仍可作为上下文发送。

## Acceptance criteria

- [x] AC-1: 内置浏览器页内可进入选取模式：悬停高亮、点击选中、Esc 退出；退出后页面无脚本残留，选取模式外无注入。
- [x] AC-2: HTML 预览提供同一交互与同一 payload 格式；选中后可在 Monaco 打开的同一文件中高亮元素所在源码段。
- [x] AC-3: 选中结果以元素引用芯片进入会话输入（含 selector、outerHTML、计算后 CSS、bbox 与高亮截图），与用户指令一同送达 AI。
- [x] AC-4: AI 以元素引用在工作区定位对应源码并完成修改；本期定位手段为文本检索。
- [x] AC-5: 修改后可在同一预览面刷新看到效果，闭环不切换到外部浏览器。
- [ ] AC-6: 在各引擎已支持的本地平台上，分别验证 Janus、Codex、Claude Code、OpenCode、Pi、DeepSeek Harness 和 Antigravity CLI 的会话输入。同时打开两个会话，确认只有目标草稿收到引用并保留原有文字，提交后核对各引擎实际收到的元素描述及截图传递方式。
- [x] AC-7: 同时打开 A、B 两个会话并选中 A。直接点选元素后，A 的草稿自动追加引用。通过下拉指定 B 后，本次引用进入 B 的草稿。工作台仍选中 A 时，再次直接点选的引用进入 A。三次点选都由用户自行发送草稿。

## 实施与验证

macOS arm64 上的真实 Electron 测试从内嵌和弹出浏览器点选两个同名按钮中的第二个，核对 Janus 草稿、选择器、计算样式、截图和取消操作。独立 HTML 编辑器覆盖本地服务和 `srcDoc`。在 50% 缩放且关闭页面脚本时，88px 按钮的屏幕宽度为 44px，Monaco 选中对应标签。测试见 `tests/e2e/element-picker-desktop.spec.ts`。

同一桌面测试启动真实 Codex CLI，使用本地模型服务核对用户文字、元素描述和图片输入，再由 CLI 执行源码补丁。刷新原浏览器标签后，两张卡片的按钮文字分别为「Buy」和「Subscribe」。

六种终端的会话界面测试核对了实际提交给适配器的文本及图片参数，双会话测试核对默认接收、单次改投和原有草稿。测试见 `tests/e2e/element-picker-input.spec.ts`。macOS 上还用真实 Claude Code 和 Antigravity CLI 对接本地模型服务，分别核对了元素描述中的截图路径和原生图片字节。AC-6 的跨平台逐引擎实测仍待补齐，OpenCode、Pi、DeepSeek Harness 本轮覆盖到会话提交接口。

## Alternatives considered

- 只做内置浏览器（需求原话的字面范围）——最强理由是忠实原话、零多余入口。划掉它的理由是 HTML 预览上映射近乎免费（文件已知），两边协议同构，同批只增约两成成本，换来产品内交互一致。
- HTML 预览先行再攻内置浏览器——最强理由是便宜地先跑通闭环。划掉它的理由是核心诉求（看运行中项目说不清元素名）交付最晚，两套注入拆两批做重复上下文切换。
- 改运行中 DOM（DevTools 式即时改）再落盘——最强理由是体验即时。划掉它的理由是与「无页面脚本写通道」的既有边界正面冲突，审计面大，收益可用「改源码＋刷新」逼近。
- 元素上下文做 AI 可调用工具——最强理由是 agent 能主动索取选中元素。划掉它的理由是等于给 agent 开页面读通道，属 surface 注记里需独立 protocol／switch／audit 的范围，本期以用户点选的推模式满足。
- 源码映射 `file:line` 提进本期验收——最强理由是定位一步到位，业界对照描述将其列为标配传输物。划掉它的理由是 sourcemap／组件树解析是独立工程，框架覆盖不全时给错行比不给更糟；目标态保留、二期交付。

## Reference

需求短语由用户 2026-10-23 提出（「内置浏览器功能希望能有选择元素功能，我可以让AI按照这个元素位置改」），两面都做的范围经当轮讨论敲定。同日用户提供业界对照描述（痛点／传输物／产品对标），对齐后 payload 补入计算后 CSS、祖先层级链与默认高亮截图，源码映射明确为目标态（本期文本检索、`file:line` 留二期）。对标产品：Cursor Design Mode（内置浏览器点选生成 Diff）、Bolt.new／v0.dev／Lovable（预览圈选锚定组件改写）、Stagewise 类 AI Inspector 扩展（DOM＋CSS 打包进 prompt）、Builder.io Visual Copilot（可视化点选编辑）。模式先例：`stablyai/orca` 的 Chromium element picker（HTML＋CSS＋截图进 prompt），见 [desktop-ade-mit-survey](../../../desktop/desktop-ade-mit-survey.md) 借用表；本篇即该借用在预览面的落地点，补上其 landing 列此前未单独命名的缺口。

相关设计：[browser-surface](../browser-surface.md)（内置浏览器载体与注入边界）、[artifact-preview](../../../agent/requirements/artifact-preview.md)（HTML 产物自动预览，点选的典型对象与来源）、[file-editor-experience](../../files/file-editor-experience.md)（`HtmlPreviewFrame` 视口／缩放与 Monaco 分栏）。`HtmlPreviewFrame` 见 `src/renderer/src/components/viewers/HtmlPreviewFrame.tsx`，原生视图管理见 `src/main/browser/surface-manager.ts`。
