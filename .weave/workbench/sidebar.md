---
id: workbench-sidebar
role: decision
state: confirmed
inputs:
  - src/renderer/src/components/TitlebarToolGroup.tsx
  - src/renderer/src/components/right-tools/AuxiliaryPanelButtons.tsx
  - tests/e2e/tool-palette.spec.ts
  - src/renderer/src/right-tools/registry.ts
  - src/renderer/src/extensions/builtins.tsx
  - tests/unit/right-tool-dock.test.ts
---
# 右上角工具箱与右栏

左侧负责项目与会话导航。右上角四宫格是唯一的工具箱入口，点击后向左展开文字和菜单。常用工具沿用用户置顶顺序，其余工具按当前项目和全局分组。已打开的文档仅列出当前工作树的内嵌文件。再次点击、选择条目、按 Esc 或点击菜单外都可关闭菜单。

右栏按钮优先收起可见的文件树或 Git 面板，否则控制已打开的工具区。收起保留标签与草稿，文件标签的关闭按钮只关闭该文件。仅有文件预览时省去上方的工具标签行，多工具或分屏时保留。

活动工具决定内容和选中状态。浮层与固定右栏使用独立布局，收起过程中避免内容跳动。最后一个工具关闭后释放宽度，文件图标沿用共享映射。
