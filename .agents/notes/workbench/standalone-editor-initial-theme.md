---
{
  "schema": "harness-note/2",
  "id": "426a6a02-88c3-4b47-9a95-4bb45e1693b4",
  "kind": "note",
  "lifecycle": "accepted",
  "created": "2026-10-18",
  "updated": "2026-11-28T09:15:38Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/19cd1394-b2cb-4819-8fde-5f12de16574c"
}
---

# 应用启动与独立编辑窗口的首屏主题

文件树双击打开的编辑预览窗口原先使用固定浅色原生底色，组件挂载后才读取主题；黑色主题用户会先看到浅色窗口和加载页，再切换到黑色。

主窗口在创建前读取持久化主题，隐藏创建，首次可绘制后显示。开发与打包入口都传入主题、画布色及明暗方案，HTML 在 React 挂载前先绘制对应画布。Windows 和 Linux 主窗口也用这个颜色作为原生背景。

macOS 主窗口使用无系统描边和阴影的透明 NSWindow，内容层裁切圆角。侧栏展开时，项目树与上方的标题栏共用一列背景，透明度滑块同时控制主题着色和 AppKit 材质。0% 绘制主题底色，默认 80% 带轻微磨砂，100% 隐藏原生材质并清空主题着色，露出窗口后方的真实像素。macOS 26 起使用 clear 风格的 NSGlassEffectView，macOS 15 使用低强度的 NSVisualEffectView。文字和控件保持全不透明，导航文字与图标的阴影仅覆盖字形和笔画。系统减少透明度或强制颜色模式使用实色主题。

终端对话和 SuperAgent 工作区的欢迎页与消息列表共用纯色画布。macOS 主窗口在「外观」中单独保存对话背景透明度，默认 0%。AppKit 磨砂裁到侧栏的实际宽度。可见对话通过工作台底层绘制一次主题色，100% 时显示窗后的原始像素，普通终端、相邻工具与输入框各自绘制背景。系统要求降低透明度、强制对比色或原生材质不可用时，画布使用主题纯色。

`EditorWindowManager.open` 在创建前读取持久化主题，通过共享主题注册表获得窗口底色，以隐藏状态创建窗口，首次可绘制时显示。开发 URL 与打包文件查询参数均携带主题快照。HTML 头部在样式和模块加载前设置主题标记、明暗方案与背景回退值；背景优先使用主题 CSS 变量，后续切换主题不会被启动快照锁住。渲染入口等待主题与语言初始化后才挂载 React，使加载占位和 Monaco 的首次渲染采用同一主题。

主题快照仅服务首屏，持久化配置和现有主题变更广播仍负责运行时同步。并发打开同一项目的文件仍复用一个窗口，未就绪窗口不会因第二次打开而提前显示。原生底色修复覆盖主窗口与独立编辑预览窗口；独立浏览器的原生窗口创建策略未调整，透明 Toast 保留原有透明首漆。

## 验证

macOS 桌面测试用 ScreenCaptureKit 同时采集工作台和较大的测试背景窗，将侧栏内部、外缘及圆角与同一扫描线上窗外的参考像素比较。浅色、深色与两像素细线可检出固定灰膜及残留模糊。macOS 27 arm64 的实际 dev 窗口在 100% 时，采样的最大 RGB 通道差为 0。桌面回归也覆盖失焦首击、透明度调节、主题切换、重启恢复和辅助功能回退。

主窗口启动修复后，`npm run typecheck`、`npm run build:app` 与所涉源文件 ESLint 通过；`npx vitest run tests/unit/editor-window-manager.test.ts tests/unit/planche-theme.test.ts` 共 18 项通过。`npx playwright test tests/e2e/desktop-smoke.spec.ts tests/e2e/editor-window-tabs.spec.ts --project=desktop --workers=1 --grep 'startup theme|file opens share' --output=artifacts/startup-theme` 共 3 项真实 Electron 测试通过：分别用已保存的浅深主题冷启动检查原生背景及页面主题，再在带逐帧采样的页面重载中检查空白阶段至 React 挂载的背景一致性，同时回归独立编辑窗口。人工核对浅深启动截图。`npm run check:notes` 为 0 错误、17 项既有外部链接诊断；未运行安装包验收。

`npx vitest run tests/unit/editor-window-manager.test.ts` 共 4 项通过，覆盖浅深主题的原生底色、开发与打包启动参数、并发复用及首次绘制前隐藏。`npm run typecheck` 与 `npm run build:app` 通过。

`npx playwright test tests/e2e/editor-window-tabs.spec.ts --project=desktop --workers=1 --output=artifacts/editor-initial-theme` 通过 1 项真实 Electron 测试：将主题读取延迟 400ms，逐帧记录有内容时的主题，确认均为黑色且未出现浅色背景；检查原生背景为黑色、窗口内切换浅色后背景正常更新，并继续验证多文件标签复用、切换及窗口操作。人工核对产出的黑色编辑器截图。该测试使用构建产物，未运行安装包验收。

所涉源文件 ESLint 为 0 错误，独立编辑器保留 2 项既有 effect 依赖警告；测试文件受仓库 lint 忽略规则排除。`npm run check:notes` 为 0 错误、17 项既有外部链接诊断。
