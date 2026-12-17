---
id: workspace-worktrees-scope
role: decision
state: confirmed
inputs:
  - src/main/git/worktrees.ts
  - src/renderer/src/features/workspace/actions.ts
---
# 工作树决定文件与会话范围

统一路径分隔、大小写语义和项目身份。选择器复用稳定引用，未切换时避免无效刷新。切换后文件树与 Git 跟随有效工作树，侧栏会话按各自运行目录归类。
