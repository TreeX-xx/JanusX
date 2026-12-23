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
      basis: 542faa47b62caa7670e6f1177a71631384577db13e299c7d49a557fccf6191a0
      method: "浏览器用例先显示一项工作再加入另一原始输入，确认同屏出现两条各自的最新输出。只读回放原始对话，恢复两张已交付卡，排除更早的已完成工作。另用单测验证不同对话隔离。"
      result: pass
    expect: 在同一对话先后发送两条独立指令，让两个 Worker 的运行时间重叠。默认画布同时显示两个 Worker 的最新输出，无需切组。此前已完成但未关闭的工作和其他对话的工作不混入。
  layout:
    proof:
      basis: f45ce8ff79ad9bac72a3a20136e0e1ee921319d52cb4f3b7827eea706fba19c4
      method: "浏览器检查 1480、670、390 像素宽度的卡片位置、等宽、14 像素间距、缩略图归属和长输出滚动，复查单卡、三卡和独立任务混合预览截图。原预览图未改。"
      result: pass
    expect: 单卡居中。双卡按确认稿在宽屏等宽并排，分栏宽度不超过 650 像素时上下排列。三项独立工作按可用空间自适应。有预览时截图和文字各归原卡，长输出可独立滚动。
  continuity:
    proof:
      basis: 1d0e709576fc33f60bd09726d9041580dd4db5a363571791033f9c656341ae92
      method: "浏览器模拟两项独立工作，确认先完成的卡留在原位、另一卡继续显示输出，定向补充草稿保留。切换工作详情与原生会话、放大返回、从已有记录和详情打开 Git 后返回，核对阅读位置与文件展开状态。切换报告版本后确认旧检查撤下，输入草稿不变。"
      result: pass
    expect: 并行工作中一项先结束，结果留在原位，另一项继续更新。查看报告、放大和收起不打乱卡片位置、输入草稿或补充目标。历史工作可从已有记录查看。
  ownership:
    proof:
      basis: 1cb646914f8a7aa0e54fa9f1d4521185de546432241934731696ce1585bdae74
      method: "superagent-board 确认底层按项目和原始输入分组。浏览器回归定向补充、审批、答复、停止和编排总览切换。桌面双 Worker 流程验证依赖顺序。"
      result: pass
    expect: 同屏的两项工作仍按项目和原始输入独立归组。向其中一项补充、答复、审批或停止，只影响目标工作。多个复杂编排仍可通过总览切换，既有依赖和调度顺序保持。
---
# 同一对话的独立 Worker 同屏展示

2026-12-22 确认沿用现有双卡预览图。用户在同一对话中先后派发性能评估和工具箱分析，希望在两项工作重叠期间看到各自进展。工作归属沿用[原始分组规则](entry.md)，默认画布可跨独立工作组展示。各卡按实际工作身份更新，独立任务之间不画依赖线。

## 已确认的布局

保留本地设计原稿 `design/superagent/workspace.html` 和预览图 `design/superagent/screens/workspace-v13-pair-mixed-wide-dark.png`，直接沿用图中布局，不重画。双卡整组最宽 1160 像素，默认间距 14 像素。工具栏与卡组边缘对齐，截图完整显示在所属卡片正文上方，保留输出、底部操作和共用输入框。是否带图不改变任务归属。
