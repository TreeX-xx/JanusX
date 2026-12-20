---
id: workbench-navigation
role: decision
state: confirmed
inputs:
  - src/shared/ipc/terminal.ts
  - src/main/ipc/terminal-handlers.ts
  - src/renderer/src/components/Sidebar.module.css
  - tests/e2e/sidebar-design.spec.ts
  - tests/e2e/sidebar-collapse.spec.ts
---
# 工作区与终端侧栏导航

按工作区组织终端，按运行与待交互状态提示用户。悬停、键盘和菜单共享行操作，触发前校验原目标。操作菜单与行选择分开，避免右键或关闭误切工作区。

左下角的设置入口在侧栏展开时显示 JanusX 和设置文字，折叠时保留双色 X。悬停、键盘聚焦或设置页打开时，X 的两笔展开为调节滑杆。移开时滑块先收拢，笔画再合回 X。中途移回可从当前形态继续，按钮位置和大小保持不变。开启减少动态效果后直接切换形态。
