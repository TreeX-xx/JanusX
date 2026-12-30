---
id: workbench-sidebar
role: decision
state: confirmed
inputs:
  - src/renderer/src/components/TitlebarToolGroup.tsx
  - src/renderer/src/components/right-tools/AuxiliaryPanelButtons.tsx
  - tests/e2e/global-tools.spec.ts
  - src/renderer/src/lib/workspace-pane.ts
  - src/renderer/src/right-tools/registry.ts
  - src/renderer/src/extensions/builtins.tsx
  - tests/unit/right-tool-dock.test.ts
---
# 右上角工具箱与右栏

左栏顶部保留「新建会话」「会话历史」的顺序。启用插件后，第三项用 Janus 双眼图标打开 [SuperAgent](../agent/superagent/entry.md)，工作中轻微呼吸，待审批或答复时显示数量。SuperAgent 不列入工具箱或右侧标签。右上角四宫格是唯一的工具箱入口，点击后向左展开文字和菜单。常用工具沿用用户置顶顺序，其余工具按当前项目和全局分组。已打开的文档仅列出当前工作树的内嵌文件。再次点击、选择条目、按 Esc 或点击菜单外都可关闭菜单。

文件树、Git、[分叉审查](conversation/fork.md) 和已启用的 [Remote](../plugins/integrations/remote.md) 复用右侧工具区的标签、分屏和收起状态。它们跟随当前项目与工作树，未选项目时入口不可用。重复选择会定位到已有标签，切换工具不再叠加宽度。未打开任何工具时，右上角展开按钮默认打开当前项目的文件树。分叉审查跟随当前选中的本地原生会话，对话工具栏也能打开同一标签。窄窗中工具可占据整个内容区，收起后返回项目。

[右侧空间跟随所选会话](session-tools.md)，收起保留工具布局与草稿。浏览器和蓝图可从工具栏跨会话固定一个工具，和工具箱常用项的置顶顺序分别管理。文件标签的关闭按钮只关闭该文件。仅有文件预览时省去上方的工具标签行，多工具或分屏时保留。Remote 保留原视图 ID，从工具箱或会话标记进入同一标签，收起工具区保留受管会话的绑定。独立检查器仍供声明在右栏的插件使用，检查器可见时右上角按钮优先收起它。
