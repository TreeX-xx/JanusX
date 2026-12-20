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
    proof:
      basis: 8fa526b34d10cbc41533c3355af10fb7c2cccccfee174eb4edd1ee5cf9f2b9cc
      method: "在 global-tools.spec.ts 打开 one.md 与 two.md，核对一个预览页和两个内部文件标签，并通过工具箱重新选中原文件。通过同一标题栏按钮收起和展开工具区。再运行 unified-file-window.spec.ts 将原生浏览器拖至预览下方，展开后再次检查分屏和原页面。通过 extensions.spec.ts 验证右侧扩展仍可单独固定。"
      result: pass
    expect: 文件预览加入已有工具窗格。打开多个文件只增加内部文件标签。右区收起后从同一标题栏按钮恢复，主动分屏后可同时查看文件与工具。RightDock 有独立入口。
  ac-2:
    proof:
      basis: 43f7e8675b8b66f58c5a2c3d7595d56216a5d28ca4df48d50db81b700914f30c
      method: "用 global-tools.spec.ts 核对收起恢复前后的活动文件、宽度、双栏模式和草稿。在浏览器标签上长按关闭预览，取消后核对草稿，分屏后再次长按并选择放弃。运行 unified-file-window.spec.ts 将两个标签迁移到浮窗再嵌回，核对新增文件与未保存内容。核对标题栏收起提示、文件关闭按钮及更多菜单里的浮窗图标与文字。"
      result: pass
    expect: 文件预览收起、恢复和反复切换保留标签、草稿、活动文件、宽度及既有支持的查看状态。收起、关闭文件、迁移浮窗三者的图标与提示清楚区分，关闭保护不退化。
  ac-3:
    proof:
      basis: 3f4a3fe1d597176dc7cb11c8d46d3547db06ab9a64f0cfc0be0b743bbebfba8c
      method: "运行 global-tools.spec.ts 的中英文辅助面板用例。在 1500 × 900 固定外窗拖动分隔线，将含多会话和长名称的项目区压至 360 像素以内，核对底栏压缩、用量数值及展开按钮边界，随后收起并恢复编辑器。"
      result: pass
    expect: 保持外层宽度不变，仅拖宽工具箱使项目区缩窄时，底栏立即按实际可用宽度精简。核心用量与展开入口不重叠、不换行、不被裁切。覆盖长项目名、长模型名、多终端及中英文。
  ac-4:
    proof:
      basis: 502a5aa8fda599ad07739aff82feaca9453367074c53341bcc5024bbdb9c1e0b
      method: "在 editor-preview.spec.ts 的浅色和深色用例检查 HTML 和 Markdown 的代码、双栏、预览单选组，使用鼠标、方向键和 End 切换，核对可访问名和选中态。缩窄、改选文件并返回后检查各自模式和菜单可达性。"
      result: pass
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
