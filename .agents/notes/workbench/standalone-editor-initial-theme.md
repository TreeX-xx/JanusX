---
{
  "schema": "harness-note/2",
  "id": "426a6a02-88c3-4b47-9a95-4bb45e1693b4",
  "kind": "note",
  "lifecycle": "accepted",
  "created": "2026-10-18",
  "updated": "2026-11-30T11:02:54Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/19cd1394-b2cb-4819-8fde-5f12de16574c"
}
---

# 应用启动与独立编辑窗口的首屏主题

文件树双击打开的编辑预览窗口原先使用固定浅色原生底色，组件挂载后才读取主题；黑色主题用户会先看到浅色窗口和加载页，再切换到黑色。

主窗口在创建前读取持久化主题，隐藏创建，首次可绘制后显示。开发与打包入口都传入主题、画布色及明暗方案，HTML 在 React 挂载前先绘制对应画布。Linux 主窗口使用主题色作为原生背景。Windows 主窗口使用支持 alpha 的画布，保留系统边框、缩放和最大化行为。

主工作台在窗口四周预留 1 CSS 像素，使用当前主题的正文色与画布色混合绘制中性轮廓。最大化和全屏布局收起轮廓。macOS 的透明 NSWindow 由内容层裁切 12 点圆角，描边沿同一弧线绘制。侧栏展开时，项目树与上方的标题栏共用一列背景。0% 显示主题底色，中间档位逐步透出桌面，100% 隐藏侧栏材质并清空着色。文字和控件保持全不透明，导航文字与图标的阴影仅覆盖字形和笔画。系统减少透明度或启用强制颜色时使用实色主题。

Windows 11 从 build 22000 起可在 Chromium 内容下方建立 Windows.UI.Composition 区域材质。HostBackdropBrush 只覆盖展开侧栏的实际宽度，随界面缩放和显示器 DPI 换算到物理像素。中间档位柔化侧栏背后的内容，会话区域可同时完全透出桌面。Windows 10 或区域材质初始化失败时，两处滑块继续调节主题底色的透明度。Windows 构建用 node-gyp、MSVC 和 Windows SDK 编译 Node-API 模块，与 macOS 构建共用加载入口。macOS 26 起使用 clear 风格的 NSGlassEffectView，macOS 15 使用低强度的 NSVisualEffectView。

终端对话和 SuperAgent 工作区的欢迎页与消息列表默认使用主题画布。支持透明的主窗口分别保存侧栏和对话的透明度，默认为 0%。滑块按原刻度保存，绘制时将刻度比例取 1.5 次幂，5% 档位透出约 1.1% 的背景。普通 Shell 和双视图会话的终端也使用对话背景设置。使用实色时，经典黑主题的终端底色为纯黑，其他主题采用各自的终端底色。相邻工具与输入框各自绘制背景。

「外观 → 终端与对话背景」将导入的 PNG、JPEG 或 WebP 等比缩至最长边 2560 像素以内，以带原文件名的 WebP 副本保存在当前配置的 IndexedDB。旧副本也可用缩略图识别。可见终端、对话和设置预览都在图片上叠加 76% 主题色。Windows 和支持透明的 macOS 窗口对合成后的背景一次性应用透明度，100% 完全露出窗后内容。选择、更换和移除图片均保留现有透明度。缺少原生透明材质的窗口也能使用图片。系统要求降低透明度或启用强制颜色时，终端、对话与预览均使用各自的主题纯色。

`EditorWindowManager.open` 在创建前读取持久化主题，通过共享主题注册表获得窗口底色，以隐藏状态创建窗口，首次可绘制时显示。开发 URL 与打包文件查询参数均携带主题快照。HTML 头部在样式和模块加载前设置主题标记、明暗方案与背景回退值；背景优先使用主题 CSS 变量，后续切换主题不会被启动快照锁住。渲染入口等待主题与语言初始化后才挂载 React，使加载占位和 Monaco 的首次渲染采用同一主题。

主题快照仅服务首屏，持久化配置和现有主题变更广播仍负责运行时同步。并发打开同一项目的文件仍复用一个窗口，未就绪窗口不会因第二次打开而提前显示。原生底色修复覆盖主窗口与独立编辑预览窗口；独立浏览器的原生窗口创建策略未调整，透明 Toast 保留原有透明首漆。

## 验证

2026-11-30，Windows 11 x64（build 26200）的 6 项 Electron 回归覆盖了三种启动主题、侧栏折叠、透明度持久化、终端与对话换图、辅助功能回退和窗口操作。在 125% 界面缩放下，用条纹背景窗采样真实桌面。侧栏设为 80% 时，其左右两侧的条纹均变柔，中部设为 100% 时仍与参考线相差至多 3 个灰阶。侧栏也调到 100% 后，两处都通过同一比对。独立检查验证了 ASAR 内的原生模块加载，以及移除该模块后两处滑块、本地图片恢复和窗口边缘缩放命中。基础透明路径在同一台 Windows 11 设备上验证，Windows 10 实机与完整安装包尚未验收。

2026-11-27，macOS arm64 的四项 Electron 回归覆盖三种内置主题、滑块即时调整、折叠、重启恢复及辅助功能回退。本地打包的应用在透明度 65% 时，侧栏空白处的渲染像素 alpha 为 89/255。原生视图检查确认毛玻璃位于窗口内容下方，深色主题使用 Dark Aqua。

macOS 桌面测试用 ScreenCaptureKit 同时采集工作台和较大的测试背景窗，检查四边描线，并将透明侧栏内部与同一扫描线上窗外的参考像素比较。浅色、深色与两像素细线可检出固定灰膜及残留模糊。macOS 27 arm64 的实际 dev 窗口在 100% 时，采样的最大 RGB 通道差为 0。桌面回归也覆盖失焦首击、透明度调节、主题切换、重启恢复和辅助功能回退。

主窗口启动修复后，`npm run typecheck`、`npm run build:app` 与所涉源文件 ESLint 通过；`npx vitest run tests/unit/editor-window-manager.test.ts tests/unit/planche-theme.test.ts` 共 18 项通过。`npx playwright test tests/e2e/desktop-smoke.spec.ts tests/e2e/editor-window-tabs.spec.ts --project=desktop --workers=1 --grep 'startup theme|file opens share' --output=artifacts/startup-theme` 共 3 项真实 Electron 测试通过：分别用已保存的浅深主题冷启动检查原生背景及页面主题，再在带逐帧采样的页面重载中检查空白阶段至 React 挂载的背景一致性，同时回归独立编辑窗口。人工核对浅深启动截图。`npm run check:notes` 为 0 错误、17 项既有外部链接诊断；未运行安装包验收。

`npx vitest run tests/unit/editor-window-manager.test.ts` 共 4 项通过，覆盖浅深主题的原生底色、开发与打包启动参数、并发复用及首次绘制前隐藏。`npm run typecheck` 与 `npm run build:app` 通过。

`npx playwright test tests/e2e/editor-window-tabs.spec.ts --project=desktop --workers=1 --output=artifacts/editor-initial-theme` 通过 1 项真实 Electron 测试：将主题读取延迟 400ms，逐帧记录有内容时的主题，确认均为黑色且未出现浅色背景；检查原生背景为黑色、窗口内切换浅色后背景正常更新，并继续验证多文件标签复用、切换及窗口操作。人工核对产出的黑色编辑器截图。该测试使用构建产物，未运行安装包验收。

所涉源文件 ESLint 为 0 错误，独立编辑器保留 2 项既有 effect 依赖警告；测试文件受仓库 lint 忽略规则排除。`npm run check:notes` 为 0 错误、17 项既有外部链接诊断。
