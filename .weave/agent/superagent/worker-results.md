---
progress:
  stage: done
  summary: "已落地原生回复、内部报告分离、卡片保护和收纳及跨重启回看。六项验收已通过，覆盖浏览器和真实 Codex 进程配合本地模拟响应的桌面验证。"
id: agent-superagent-worker-results
role: requirement
state: confirmed
rules:
  - agent-superagent-recovery
  - agent-superagent-delivery-review
inputs:
  - src/main/janus/superagent/worker-access.ts
  - src/main/janus/superagent/worker-settings.ts
  - src/main/janus/superagent/claude-worker.ts
  - src/main/janus/superagent/worker-replies.ts
  - src/main/janus/superagent/desktop-service.ts
  - src/main/ipc/superagent-handlers.ts
  - src/shared/ipc/superagent.ts
  - src/shared/worker-reply.ts
  - src/preload/index.ts
  - src/renderer/src/components/janus/workerCanvas.ts
  - src/renderer/src/components/janus/FoldedWorkers.tsx
  - src/renderer/src/components/janus/HistoryReply.tsx
  - src/renderer/src/components/janus/RecordPanel.tsx
  - src/renderer/src/components/janus/SuperAgentHistory.module.css
  - src/renderer/src/components/janus/WorkerInspection.tsx
  - src/renderer/src/components/janus/WorkerResult.tsx
  - src/renderer/src/components/janus/WorkerReportCard.tsx
  - src/renderer/src/lib/worker-evidence.ts
  - tests/unit/worker-replies.test.ts
  - tests/unit/superagent-ipc.test.ts
  - tests/unit/superagent-work-ui.test.ts
  - tests/e2e/desktop-superagent.spec.ts
  - tests/e2e/desktop-worker-inbox.spec.ts
  - src/renderer/src/components/janus/workerBoard.ts
  - src/renderer/src/components/janus/useSuperAgentWorkFeed.ts
  - src/renderer/src/components/janus/SuperAgentBoard.module.css
  - src/renderer/src/components/janus/SuperAgentBoard.tsx
  - src/renderer/src/components/janus/WorkerTile.tsx
  - src/renderer/src/components/janus/WorkerTurnOutput.tsx
  - src/renderer/src/components/janus/SuperAgentHistory.tsx
  - tests/unit/superagent-board.test.ts
  - tests/unit/conversation-topics-ui.test.ts
checks:
  reply:
    proof:
      basis: 3417a14dbcb6412e675a3496ba857579402b1b12a7f5296374d17b55a7e92f3f
      method: "Chromium 复测卡片回收的阅读位置和多成果、提问、失败提示。两个菜单先展示公开回复，执行过程默认折叠，已有记录可逐轮核对文件、指令和 24 次操作中的失败。Electron 跨重启回看未展示内部报告。"
      result: pass
    expect: Worker 完成后原卡保留本轮原生最终回复、成果预览和可展开的执行记录。完成时不重置阅读位置。工作卡、主对话和已有记录不展示内部结构化报告。需要用户答复的问题、失败和未验证范围仍清楚可见。
  join:
    proof:
      basis: b9d0f619244abe5d7cbf0d974a99baf1064c0768bc92f3047b53cdcaec5b4f9e
      method: "superagent-board 与 Chromium 复测三张卡片中的两项先完成，排队阶段保持原卡，实际启动时仅替换可让位的已读卡，其余卡片和补充草稿保持原位。自动让位后能从左上角回看，返回后顺序保持。另测有空位直接加入及原工作续接。"
      result: pass
    expect: 同一对话中一项运行、两项完成，其中一项已读。新独立 Worker 实际启动时，有空位就直接加入。只缺一个位置时仅收起一张可收起的已读卡，新卡补位，运行卡和未读卡原位保留。普通消息、追问和排队不触发让位。
  protect:
    proof:
      basis: c4cf5fcc38040427113a01645f6a42b2f889ed20faeb78600df8f7a0e711f0ca
      method: "superagent-board 覆盖阅读、放大、追问、固定和取消固定。浏览器将滚动位置设为 100，经过完成、回收、新工作加入仍为 100，无空位时保留 4 张。手选 2 张时固定卡与两个运行卡同时可见，补充草稿未丢失。"
      result: pass
    expect: 实例回收或新任务加入均不自动收起正在阅读、放大、追问或固定的卡片。没有可让位的卡片时扩展画布，保留原有阅读位置和定向草稿。取消固定后恢复普通规则。
  retire:
    proof:
      basis: 81db94d0bbf2e69b8912658fb34946bbce0d5e1fdf5a8eda65d94b63f88b7be8
      method: "superagent-board 模拟同组运行、已读、未读和已固定的完成工作并回收实例，只有已读且无保护的卡片收起。浏览器核对未读结果让位后回看不执行。桌面 worker-inbox 验证重启后查看结果、保持已读且执行次数不变。"
      result: pass
    expect: 仍有其他任务运行时，回收已完成的实例只自动收起已读且未受保护的卡片。未读卡继续展开，后续确需让位时保留未读标记。收起不关闭工作，回看不启动 Worker。
  last:
    proof:
      basis: 9edb844d8b5975063d83b8cd35e0a14365d817d69aefc6fd18ccbff9979a3340
      method: "浏览器模拟最后一批全部结束并回收，硬刷新后仍保留原有三张及固定状态，已收起的工作从最近完成回看，返回时保持原顺序。桌面 worker-inbox 以相同用户目录重启，确认保存的结果可读且不会重跑。"
      result: pass
    expect: 最后一项完成后，保留当前最后一组展开的卡片。没有新任务时，即使全部实例已回收，切换会话或重启后仍能回看。用户主动收起过的卡片不自动弹回。
  history:
    proof:
      basis: eaf6322d62367b53bee4bc836d44d938c70346c41462257c3cc780853623d0d2
      method: "Chromium 对照 1100 和 320 像素下两个菜单的位置、宽度、字号、单行高度和底部入口。验证收起四项、重载、单项及整组放回、悬停提示、Esc 返回原行与工具栏、未读及追问，回看和放回没有执行请求。Electron 重启后已读和原执行编号不变。"
      result: pass
    expect: 连续收起四项完成工作后，从当前对话的「已收起」能找到全部四项。单项或整组放回画布均不重跑。未读状态保留，能按原工作和回合恢复公开回复与成果，明确追问时续接原工作。
---
# Worker 完成后的原生回复与卡片收纳

2026-12-28 确认设计并接入桌面工作区。用户可能在 Worker 完成后才回来阅读，需要保留工作现场，同时避免旧卡片不断堆积。本需求延续[独立 Worker 同屏展示](parallel-view.md)，取代[原工作区设计](entry.md)中完成后用报告摘要替换回复、向用户展示结构化报告的约定。

## 用户阅读与内部交接

Worker 通过 `report_work` 向 SuperAgent 提交结构化报告，另用自然语言完整回答用户。卡片保留原生 Markdown、图片、文件链接和执行过程。单项工作完成时 SuperAgent 简短提示，协作任务需要汇总或用户要求总结时再综合说明。原生回复缺失时，由 SuperAgent 根据报告说明已知结果和缺口，明确区分补充说明与原文。保留[按需验收](delivery-review.md)及依赖交接规则。

## 何时收起

完成时只更新状态，不设消失倒计时。[实例回收](recovery.md)照常释放资源，已保存的结果独立于进程保留。回收时先保护正在阅读、放大、追问或已固定的卡片。若全部工作已结束且没有新任务，最后一组保持现状。其余情况下，已读的完成卡收进「最近完成」，未读卡留在画布。

新独立 Worker 真正启动且位置不足时，按缺少的位置数收起已完成的卡片，已读优先，必要时才收起未读卡。运行中或受保护的卡片不参与让位。用户可主动收起已完成且未固定的卡片，整组符合条件时可一次收起。独立卡片让出空间，存在依赖时保留小节点。卡片和整组的收起按钮只显示图标，工具栏的「已收起」显示图标和数量，悬停或键盘聚焦时显示名称。点开后按当前对话列出全部收起项，支持阅读原回复、单项放回和整组放回。「最近完成」只保留自动让位的三个快捷入口。收起、放回都不会触发执行或改变已读状态。

## 设计参照

本地交互稿 `design/superagent/workspace-janus.html#worker-join` 可切换「加入前」「新任务加入」「全部完成」，演示原位补位、固定、收起、放回和定向追问。示例的三张展开卡仅用于演示，3 项上限适用于「最近完成」。自动布局在窄窗按 2 张、常规窗口按 3 张考虑让位，也尊重手选的 2、4、6 张布局。保护中的卡片可以超出自动布局容量。点「最近完成」先单独阅读，返回不改变卡片顺序，点「放回画布」才恢复常驻。

「本对话已收起」与「已有记录」在同一工作区右上角打开，共用标题栏、列表和底部操作区。收起列表保留未读圆点，点击标题先读原回复，按需展开执行过程。点击行尾图标可直接放回画布，多项时可放回整组。按 Esc 从回复回到原行，再按一次回到收起图标。

交互稿 `design/superagent/workspace-janus.html` 的 `#folded-records` 和 `#saved-records` 可分别预览两个菜单，`#work-report` 对应[已有记录](continuity.md)的阅读入口。默认先看公开回复，按轮次展开文件变更、执行过程和本轮指令。操作按类型与结果归组，失败与中断单列。旧轮次只读，切回最新一轮后再续接。

## 保存与恢复

项目快照提供工作归属、执行记录与报告版本。按根对话保存卡片顺序、完整收起列表、自动让位的最近记录、固定状态和已见结果时间。已读按项目、工作和结果资源区分，回收不阻塞释放执行资源。

逐行改动和行数只使用与当前报告、执行、原生会话和回合均匹配的补丁。缺少补丁时，若有交付检查点则标明相对基准提交的文件清单，可能包含之前的改动。不会把工作区今天的改动归到历史回合。

桌面服务将已完成的公开回答、进度文字和操作类型及状态保存在 worker-replies 目录，按执行标识写入。读取时核对项目、工作、报告、执行、原生会话与回合。原始参数、工具输出、内部报告和推理不写入该副本。老版本 Codex 可从仍存在且回合匹配的日志恢复公开回答。找不到原文时使用明确标注的交付摘要。原生 Markdown 中的图片和文件链接仍依赖对应资源可访问。
