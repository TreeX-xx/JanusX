---
progress:
  stage: done
  summary: "同一对话的独立工作默认同屏，先完成的一项留在原位。保留原分组和已确认的双卡布局，已复查旧对话恢复、宽窄屏、报告查看和定向操作。"
id: agent-superagent-parallel-view
role: requirement
state: confirmed
rules:
  - agent-superagent-entry
inputs:
  - src/renderer/src/components/janus/workerBoard.ts
  - src/renderer/src/components/janus/SuperAgentBoard.tsx
  - src/renderer/src/components/janus/SuperAgentBoard.module.css
  - src/renderer/src/components/janus/WorkerTile.tsx
  - tests/unit/superagent-board.test.ts
  - tests/unit/conversation-topics-ui.test.ts
checks:
  together:
    proof:
      basis: f94a55c07b6ec0c0949017bdcb8a6b2a9caa50705b990552644b753d1624fdf4
      method: "Windows 运行 superagent-board 和 conversation-topics-ui 定向回归。模拟宿主交错推送两个独立任务并核对同时可见、完成后同伴保留及更早完成项和其他对话隔离。只读分析转实施时只显示一张可回看失败报告的工作卡，另测同名独立任务、待答问题与待发输入不折叠。"
      result: pass
    expect: 在同一对话先后发送两条独立指令，让两个 Worker 的运行时间重叠。默认画布同时显示两个 Worker 的最新输出，无需切组。此前已完成但未关闭的工作和其他对话的工作不混入。
  layout:
    proof:
      basis: 1ac4c38f3c8d97e160115a3d519642223ca4c8c803d18c6e22809d6e2b5920bb
      method: "Chromium 先复现双卡时记录栏距工作区顶部约 184 像素。修复后在 1100 像素宽的工作区依次回收两张已读卡，双卡与单卡下记录栏均距左 16、距顶 8 像素，卡组上下留白相等。长输出滚动及 320 像素宽窗口内横向滚动任务列表后位置不变，更多记录可打开。另复测空记录、窄窗双卡堆叠、三卡预览归属和独立滚动。"
      result: pass
    expect: 单卡居中。双卡按确认稿在宽屏等宽并排，分栏宽度不超过 650 像素时上下排列。三项独立工作按可用空间自适应。有预览时截图和文字各归原卡，长输出可独立滚动。「最近完成」固定在当前工作区左上角，距左侧 16 像素、顶部 8 像素。单卡和双卡在下方剩余空间居中。卡片增高、收起或滚动时记录栏保持原位，窄窗只横向滚动任务列表，无记录时不占位。
  continuity:
    proof:
      basis: fd4433a8ce8b93b24197df2013fc13b574c90e3b848dd1bc2be5ce7689217351
      method: "Chromium 验证独立工作重叠执行时先完成的卡片留在原位，两条并行分支的同名编排各自跟随原消息。核对已收起记录、单项和整组放回、补充目标和阅读位置。"
      result: pass
    expect: 并行工作中一项先结束，结果留在原位，另一项继续更新。查看报告、放大和收起不打乱卡片位置、输入草稿或补充目标。历史工作可从已有记录查看。
  ownership:
    proof:
      basis: 423b336d91be0541af705e5911e591727bdb550d2153f0dcfd12582bf287d805
      method: "superagent-board 核对项目、原输入与总览分组。浏览器四卡分别执行补充、答复和审批，核对停止及切换对象。桌面双 Worker 实测依赖顺序。"
      result: pass
    expect: 同屏的两项工作仍按项目和原始输入独立归组。向其中一项补充、答复、审批或停止，只影响目标工作。多个复杂编排仍可通过总览切换，既有依赖和调度顺序保持。
---
# 同一对话的独立 Worker 同屏展示

2026-12-22 确认沿用现有双卡预览图。用户在同一对话中先后派发性能评估和工具箱分析，希望在两项工作重叠期间看到各自进展。工作归属沿用[原始分组规则](entry.md)，默认画布可跨独立工作组展示。各卡按实际工作身份更新，独立任务之间不画依赖线。

## 已确认的布局

保留本地设计原稿 `design/superagent/workspace.html` 和预览图 `design/superagent/screens/workspace-v13-pair-mixed-wide-dark.png`，直接沿用图中布局，不重画。双卡整组最宽 1160 像素，默认间距 14 像素。工具栏与卡组边缘对齐，截图完整显示在所属卡片正文上方，保留输出、底部操作和共用输入框。是否带图不改变任务归属。
