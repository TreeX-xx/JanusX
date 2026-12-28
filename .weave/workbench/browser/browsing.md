---
progress:
  stage: done
  summary: "已交付工作台内临时全屏、全局与项目收藏、单层文件夹管理和新标签页快捷入口，独立窗口可沿用收藏并重新打开 HTML 预览。"
id: workbench-browser-browsing
role: requirement
state: confirmed
inputs:
  - src/renderer/src/components/browser/BrowserSurface.tsx
  - src/renderer/src/components/browser/BrowserSurface.module.css
  - src/renderer/src/components/browser/BrowserBookmarks.tsx
  - src/renderer/src/components/browser/BrowserBookmarks.module.css
  - src/renderer/src/components/browser/useBrowserBookmarks.ts
  - src/renderer/src/components/browser/ElementPickerControl.tsx
  - src/renderer/src/components/TerminalArea.tsx
  - src/renderer/src/services/browser.ts
  - src/shared/ipc/browser.ts
  - src/shared/browser-bookmarks.ts
  - src/main/browser/bookmarks.ts
  - src/main/browser/surface-manager.ts
  - src/main/ipc/browser-handlers.ts
  - src/preload/index.ts
  - tests/e2e/browser-surface.spec.ts
  - tests/e2e/island-harness/browser-surface.tsx
  - tests/e2e/desktop-smoke.spec.ts
  - tests/unit/browser-bookmarks.test.ts
  - tests/unit/browser-ipc-contract.test.ts
  - tests/unit/browser-surface-manager.test.ts
checks:
  expand:
    proof:
      basis: 8d084be14ea5d34718ad652c7b7cf42230491447fdabf882d215bfb789f076da
      method: "在 macOS 运行 browser-surface.spec.ts 与 desktop-smoke.spec.ts 的浏览器用例。调整项目分屏和分隔条，核对全屏前后两棵分屏树、比例、原生视图边界及页面实例。用按钮与 Esc 退出，在网页聚焦时核对未提交输入，并验证先关闭收藏夹。"
      result: pass
    expect: 嵌入式浏览器可以临时占满工作台，保留地址栏和标签。再次点击或在网页中按 Esc 恢复原窗格尺寸，网页和标签实例不变。收藏面板打开时先关闭面板。
  organize:
    proof:
      basis: 3d0c007e0e3b650d11f97c0c48cb6140d3f945713294c320e8395db88c65ba15
      method: "运行 browser-surface.spec.ts 中英文界面用例和 Electron 浏览器冒烟测试。验证网页与地址栏快捷键、星标、编辑和移除、按网址筛选和空结果、文件夹操作、拖放分组和排序、在当前或新标签打开、切换项目和起始页入口。窄面板测试宽度为 320 像素。"
      result: pass
    expect: 地址栏星标和平台收藏快捷键打开收藏编辑。可编辑、移除、搜索、分组、拖拽移动和排序，管理文件夹。在当前页或新标签打开收藏。项目收藏随项目切换，起始页提供快捷入口。
  persist:
    proof:
      basis: 3537bf17e5a02e9e0689f204b74df1675973882604bee2b01713f55bfea59785
      method: "运行 browser-bookmarks.test.ts、browser-surface-manager.test.ts 和 desktop-smoke.spec.ts 的浏览器用例。更换存储实例后读取项目与全局收藏，拒绝过期写入，核对未保存临时预览地址。嵌入窗口收藏 HTML 文件并关闭标签，从独立窗口起始页打开，验证生成新预览地址并显示已收藏。"
      result: pass
    expect: 全局和项目收藏在本机持久化，嵌入与独立窗口共用。通过 JanusX 打开的 HTML 文件按文件和工作区重新打开，关闭旧标签后仍可从收藏进入。
---
# 浏览器临时全屏与收藏夹

## 工作台内放大
<!-- weave: architecture id=expand-view -->

临时全屏只改变浏览器显示区域。保留原分屏树、比例与原生网页，退出或切换工具后恢复。网页有焦点时，主进程把当前可见用户标签的快捷键转给所属窗口。服务页不接入收藏。独立窗口继续使用系统窗口控制。

## 收藏与分组
<!-- weave: architecture id=library -->

收藏夹默认显示全局条目，选定项目后可单独管理项目条目。独立窗口沿用弹出时的项目。新标签页先列当前项目再列全局，最多显示八项。文件夹为单层，删除时保留其中的收藏。主进程校验目标和版本后串行写入本机文件。普通网址仅接受无账号密码的 HTTP 和 HTTPS 地址，HTML 预览记录来源，重新打开时由预览服务分配地址。
