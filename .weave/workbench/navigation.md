---
id: workbench-navigation
role: decision
state: confirmed
inputs:
  - src/shared/ipc/terminal.ts
  - src/main/ipc/terminal-handlers.ts
  - tests/e2e/sidebar-collapse.spec.ts
---
# 工作区与终端侧栏导航

按工作区组织终端，按运行与待交互状态提示用户。悬停、键盘和菜单共享行操作，触发前校验原目标。操作菜单与行选择分开，避免右键或关闭误切工作区。
