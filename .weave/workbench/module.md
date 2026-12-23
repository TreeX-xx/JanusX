---
id: workbench
role: module
state: confirmed
dependsOn:
  - sessions
  - terminal
inputs:
  - src/renderer/src/App.tsx
  - src/renderer/src/components/TerminalArea.tsx
  - tests/e2e/workbench-performance.spec.ts
  - scripts/performance/workbench-load.mjs
---
# 工作台与交互

工作台在一个桌面窗口中组织项目导航、分屏、会话和全局工具。

## 布局中的状态归属
<!-- weave: architecture id=structure -->

侧栏选择当前项目，中部组织跨项目的会话和全局工具，右栏可固定或浮出。焦点只影响接下来的操作。会话草稿、问题、工具实例和文件修改留在原对象。

编辑草稿或收到会话用量更新时，工作台保留其他工具实例，避免重复渲染未变化的扩展视图。用量面板收起后停止计时，退场动画结束后卸载卡片内容。再次打开时，各会话保留自己的明细展开状态，数值取自当前会话数据。

多会话与多工具的对照测试见 `scripts/performance/README.md`。分别测量载入、输入、切换、文件树搜索和关闭后的内存，核对草稿、选择和阅读位置。
