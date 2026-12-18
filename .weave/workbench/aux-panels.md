---
id: workbench-aux-panels
role: requirement
state: confirmed
progress:
  stage: done
  summary: 已整理辅助面板、底栏和预览控件，保留面板尺寸与打开状态。
rules:
  - workbench-splits
sources:
  - path: .weave/blueprint/documents/assets/requirements-373a503e.md
    at: 简化辅助面板、底栏和预览控件 · 旧版勾选 8/8
    sha256: 67e07e25c4014c1eb30cfe7b739adf663c84a4059da9641ad902bb9187339e34
inputs:
  - src/renderer/src/lib/auxiliary-layout.ts
  - tests/unit/auxiliary-layout.test.ts
checks:
  ac-1:
    expect: 文件预览加入已有工具窗格。打开多个文件只增加内部文件标签。右区收起后从同一标题栏按钮恢复，主动分屏后可同时查看文件与工具。RightDock 有独立入口。
  ac-2:
    expect: 文件预览收起、恢复和反复切换保留标签、草稿、活动文件、宽度及既有支持的查看状态。收起、关闭文件、迁移浮窗三者的图标与提示清楚区分，关闭保护不退化。
  ac-3:
    proof:
      basis: b7908690dd3cb9469d5e8dd53882b5aaca0e15b0e8091b9886496aed45187c99
      method: "运行 tests/e2e/global-tools.spec.ts 的两项 auxiliary panels preserve drafts 用例。在中英文、长项目名和长模型名、多终端下固定 1500 像素窗口，拖宽工具区至项目区不足 360 像素，验证底栏隐藏长标签、用量百分比在项目内、入口无溢出且可展开。"
      result: pass
    expect: 保持外层宽度不变，仅拖宽工具箱使项目区缩窄时，底栏立即按实际可用宽度精简。核心用量与展开入口不重叠、不换行、不被裁切。覆盖长项目名、长模型名、多终端及中英文。
  ac-4:
    expect: HTML／Markdown 的代码、双栏、预览均为图标单选组，鼠标与键盘可选择，tooltip、可访问名称、选中态正确。默认模式与按文件偏好保留，窄态不静默改写模式。
  ac-5:
    expect: 文件标签与面板控制、文件操作具有清楚层级。单栏无重复 EDITOR／PREVIEW 标题带，HTML 无重复预览工具栏，低频项经更多菜单仍可访问。未保存标记、标签关闭与保存路径始终可达。
  ac-6:
    expect: 纸面与深色主题、内嵌与浮窗均使用同一控件基线。窄宽、中宽和宽屏下无工具按钮重叠、标签完全被挤没或无意的工具栏换行，必要页码／缩放值保持可读。
  ac-7:
    expect: 自动收起不改写手动偏好，空间恢复符合原意。临界宽度无开合抖动。面板会话、浏览器 surface、项目分屏与 worktree 作用域不因布局切换重建或串用。
  ac-8:
    expect: 回归保存、查找、HEAD 比较、差异导航、Markdown 同步滚动、HTML 脚本开关／刷新／视口／缩放、Office 翻页／缩放及图片查看。不适用的模式不出现，专业查看器不重复显示控件。
---
# 简化辅助面板、底栏和预览控件

面板收起后释放可用空间。上下文与预览保留常用信息和必要操作，窄窗下也能辨认当前目标。
