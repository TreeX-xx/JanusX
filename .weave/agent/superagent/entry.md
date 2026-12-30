---
id: agent-superagent-entry
role: decision
state: confirmed
inputs:
  - src/renderer/src/components/janus/SuperAgentWorkersTool.tsx
  - src/renderer/src/components/janus/SuperAgentStartup.tsx
  - src/renderer/src/components/janus/SuperAgentToolButton.tsx
  - src/renderer/src/components/janus/SuperAgentHistory.tsx
  - src/renderer/src/components/janus/SuperAgentReply.tsx
  - src/renderer/src/components/janus/SuperAgentWork.tsx
  - src/renderer/src/components/janus/WorkerReportCard.tsx
  - src/renderer/src/components/janus/WorkerResult.tsx
  - src/renderer/src/components/janus/workerCanvas.ts
  - src/renderer/src/components/janus/SuperAgentWork.module.css
  - src/renderer/src/components/janus/WorkerManagement.tsx
  - src/renderer/src/components/janus/WorkerManagement.module.css
  - src/renderer/src/components/janus/WorkerModelControls.tsx
  - src/renderer/src/components/janus/SuperAgentPresentation.tsx
  - src/renderer/src/components/janus/WorkerApprovalCard.tsx
  - src/renderer/src/components/janus/WorkerApprovalCard.module.css
  - src/renderer/src/components/ConversationApprovalChoices.tsx
  - src/renderer/src/components/ConversationRequest.tsx
  - src/renderer/src/components/ConversationQuestions.tsx
  - src/renderer/src/components/janus/WorkflowDrafts.tsx
  - src/renderer/src/components/janus/WorkerQuestionCard.tsx
  - src/renderer/src/components/janus/ToolCallCard.tsx
  - src/renderer/src/components/janus/ChatTimeline.tsx
  - src/renderer/src/lib/superagent-navigation.ts
  - src/renderer/src/stores/superagent-ui.ts
  - tests/unit/superagent-work-ui.test.ts
  - src/renderer/src/components/janus/SuperAgentWorkspace.tsx
  - src/renderer/src/components/janus/SuperAgentWorkspace.module.css
  - src/renderer/src/components/janus/SuperAgentTopics.tsx
  - src/renderer/src/components/janus/SuperAgentBoard.tsx
  - src/renderer/src/components/janus/SuperAgentBoard.module.css
  - src/renderer/src/components/janus/WorkerTile.tsx
  - src/renderer/src/components/janus/WorkerRecovery.tsx
  - src/renderer/src/components/janus/WorkerInspection.tsx
  - src/renderer/src/components/janus/WorkerPreviewActions.tsx
  - src/renderer/src/components/janus/WorkflowOverview.tsx
  - src/renderer/src/components/janus/WorkflowTrace.tsx
  - src/renderer/src/components/janus/WorkflowOverview.module.css
  - src/renderer/src/components/janus/WorkerTurnOutput.tsx
  - src/renderer/src/components/janus/workerPresentation.ts
  - tests/unit/worker-presentation.test.ts
  - src/renderer/src/components/janus/WorkerConnections.tsx
  - src/renderer/src/components/janus/workerBoard.ts
  - src/renderer/src/components/janus/workDetailSnapshot.ts
  - src/renderer/src/components/janus/useSuperAgentWorkFeed.ts
  - tests/unit/superagent-board.test.ts
  - tests/unit/conversation-topics-ui.test.ts
  - tests/e2e/desktop-superagent.spec.ts
  - tests/e2e/desktop-worker-inbox.spec.ts
---
# 插件入口与 Worker 预览

左栏第三项、终端选择页、Island 和恢复入口跟随插件启用状态。左栏入口位于会话历史下方，和工作区左上角的 SuperAgent 标题共用 Janus 双眼图标。工作区左上角的「最近完成」只列快捷入口，查看全部工作统一从右上角的「已有记录」进入。各入口打开同一个主工作区，独立于工具箱。切回普通会话保留工作卡、输入与后台执行。需要同时查看时，可将左栏 SuperAgent 拖到普通会话边缘，或通过工具栏[与当前会话并排](../../workbench/session-tools.md)。分屏复用同一个 SuperAgent，选中哪一侧就显示对应的工具。停用时隐藏入口并返回普通会话。工作卡和通知打开对应项目与执行实例，预览分屏不改变原始工作归属。

## 对话里的工作区

SuperAgent 在主工作区加载，[成果预览](tool-preview.md)复用它自己的右侧工具区。首次进入空工作区时，在输入框上方播放 JanusX 点阵和字标扫描，约 2.6 秒后淡出。工具栏和输入框从首帧可用，打字、中文组词、粘贴或写入草稿立即结束动画，保留输入焦点和内容。打开会话、工作卡、查找、记录或流程后不再重播。隐藏分栏和后台窗口暂停计时，减少动态效果时直接显示静态字标。启动动画与历史恢复分别计时，恢复期间可以起草，就绪后才能发送。待机时仅向读屏软件播报就绪和恢复状态。没有工作卡时，发送新消息自动展开主对话。手动收起后，普通回复不会再次展开主对话。没有工作卡的历史对话可从悬浮回复展开，待确认事项、路由歧义、发送失败和恢复中的计划仍可处理。产生实际工作后，卡片在当前分栏内展开，不再提供独立的 Worker 侧栏。通过「已有记录」可集中查看其他工作的状态、未读结果、原始指令和原生回复。通知优先定位当前对话的工作卡或待确认事项，其他工作在「已有记录」中定位。已处理的审批回到对应工作的状态，避免反复抢占焦点。

主对话和并行话题的问候、流式回复及历史回复统一使用 Janus 双眼图标。主对话只保留输入框上方居中的展开和收起按钮，使用完整的 Janus 形象。展开后省去左上角的「返回 / 主对话」标题行。等待回复或并行查看多个话题时，底部仍可收起主对话。

主对话收起后仍可查找。按需在同一面板切换本对话消息、工作记录和已收起的工作。历史存储和清理缓存移至主智能体设置。查找对话的放大镜与「已收起」「任务管理」「常驻流程」「已有记录」共用右上角的一行图标。悬停或键盘聚焦时显示名称，已收起的卡片数也在提示里显示。放大镜出现在左侧，其他按钮位置不随对话开合移动。各按钮共用悬停、键盘聚焦和提示样式。查找和记录面板沿工具栏右侧对齐，打开一项时收起另一项。两者共用标题栏和搜索栏，点击放大镜或文字区只高亮整条搜索栏。清空关键词后光标留在搜索栏。查找对话面板最宽 456 像素，已有记录最宽 416 像素，窄分栏都保留两侧边距。查找对话时可按发言人和日期筛选，按钮显示条件数量，消息摘要标出匹配的关键词。查找时按 Esc 关闭面板并回到放大镜，跳转后可用「返回原位」恢复阅读位置，输入框保留草稿。

对话中的派工工具用任务编排、任务调度等简短名称概述。展开后仍可查看原有参数摘要。多份汇报按工作显示简短状态和工作卡入口。

当前会话及其话题共用工作区。归属来自明确的流程、原始输入或投递记录，背景引用不产生归属。主对话、工作卡和并行话题共用底部输入框。输入框上方保留可展开主对话的悬浮回复。[工作组提示](continuity.md)在回复上方显示，出现失败提示时仍可输入。空闲时显示问候。提交输入后，在宿主可用性检查返回前就显示「正在处理」，覆盖工作区判断、话题路由、保存和等待首段回复。修改尚在检查的草稿或发送失败时撤下本次提示，保留草稿。此提示不表示 Worker 已接收，也不改变流式状态和停止权限。多话题并发时优先展示最近启动的回复，结束或重开后从本会话及所属话题中取最近的 SuperAgent 回复。Worker 完成时简短提示，回复保留在工作卡。流式和已保存的回复预览将换行合并为空格，在输入框上方居中显示，宽度随分栏收窄，最大 600 px。短回复保持一行，长回复最多两行，尽量均衡行长并在标点或空格处换行。第一行较亮，第二行稍淡，超出两行的内容以省略号收尾。点击回复展开，再次点击、使用返回按钮或按 Esc 可原位收起，保留草稿、投递目标、工作卡放大状态和阅读位置。菜单优先响应 Esc。工具栏的[任务管理](continuity.md)集中展示跨项目任务与通知，当前对话有多个未结束工作组时，在任务管理内提供分组总览。历史输入在主对话中回看，底部不重复显示话题标题或已完成的交付摘要。在输入框中选择投递目标。切换阅读标签、放大、查看回复、打开管理、点进度或切换编排线都不改投递目标。停止本条作用于当前话题，停止全部分析时保留 Worker，工具栏中的停止图标在提示里显示分析数量。点卡片上的「补充」或用 @ 选择 Worker 可定向投递，目标失效时保留草稿。听写收尾期间切换目标会取消原转写。

并行工作沿用工作台底色与文字色，用细边框和连线区分任务，待答复、待审批与方案选择沿用工作台中性色，使用状态文字、圆环和细边框区分，避免用暖色标记常规待办。未放大时，普通单卡与对话阅读列同宽，双卡在宽屏上等宽并排，整组最宽 1160 像素，默认间距 14 像素。分栏宽度不超过 650 像素时双卡上下排列。工具栏与卡组边缘对齐，短内容整体居中。运行、图片预览、中断和待验证共用圆角卡片。匹配当前工作和来源的 Design 截图完整显示在卡内正文上方，保留执行输出和底部操作。长输出在卡内滚动，低矮分栏允许整个工作区滚动。多项工作在宽屏并排、窄屏纵排。

每次编排独立成组。编排外的工作按项目和原始输入分组，后续补充不改变分组。总览按等你处理、进行中和排队中分组，显示共享 Worker 名额和调度器给出的排队位次。总览可通过返回按钮或 Esc 回到画布。任务管理和常驻流程支持再次点击同一入口返回，Esc 优先关闭内层。编辑流程时返回，草稿按会话、项目和流程保留在工作区内存中。放弃改动须确认。切换双方案模式暂存原步骤。图中文字将小于 12 px 时按依赖层级纵向展示，可切回原图。

列表优先展示工作目标、当前问题和下一步操作。提案缩图只用本次报告对应的预览，返修时区分上次交付、返修和复验。窄屏优先保留目标、摘要和操作状态。可按项目、目标、流程与任务名搜索，切换缩图查看完整依赖。选待处理组优先定位需要操作的节点。直接返回总览保留搜索、筛选、视图和滚动位置。切组保留各组的放大、显示数量、连线和阅读位置。

普通工作组显示一张或两张工作卡时，每张卡独立展示匹配的 Design 截图，保留下方的真实输出。显示三张工作卡时，仅在有唯一匹配截图时突出主预览，宽屏下主预览在左侧，其他两张在右侧上下排列。无截图且两项前置工作汇入同一等待步骤时，宽屏让前置工作并排，等待步骤在底部横排。前置工作完成、后续开始执行后重新分配空间。三项无依赖工作在足够宽的画布等宽排列。决策流程保留原有提案和选择区。

每次放大工作卡都先打开「原生会话」。顶部显示任务目标，派工原文仍从「管理」查看。原生会话按顺序展示回复、工具调用和计划。两种视图共用待处理请求，切换时保留阅读位置、草稿和补充目标。收起后重新放大回到原生会话。

「工作详情」优先显示本轮最新公开进展、当前计划步骤和正在执行的操作，突出最近未成功的操作。按类型汇总次数，点击当前操作或异常可在本卡原生会话定位并展开对应输出。预览按原归属展示，已完成的文件变更按路径汇总，默认收起差异。仅从匹配当前工作的报告中提取成果预览、未验证范围和失败信息。未运行或失败的检查优先展开，Worker 自报结果与独立复核分开显示。切换报告版本时撤下旧结果，查看摘要不标记报告已读。

工作卡只展示当前执行实例的本轮输出。正文和已有记录中的最近回复沿用原生会话的流式 Markdown。正文与可展开的执行记录按原生事件次序显示，下方附本轮计划。用户向上阅读时暂停跟随。完成卡优先展示本轮原生回答和相关变更，执行过程按需展开。固定和管理收进更多菜单。阅读、固定、实例回收和让位遵循[完成卡收纳规则](worker-results.md)。

任务链接定位工作卡，待回答的问题和审批直接定位处理区。「管理」在卡片旁按需显示模型设置、派工原文、文件变更、排队与执行控制。保留输出、提问和输入框的状态，关闭工作需要确认。历史工作继续在「已有记录」里展开。

独立 Worker 按[实例恢复结果](recovery.md)区分「已中断」和「验证未完成」。前者提供「继续执行」。后者只用于当前 ready 报告的独立复核仍缺证据的情况。按[报告与按需验收](delivery-review.md)显示 Worker 自报结果，失败报告中的未运行项和浏览器权限错误不再改写状态。「重试验证」通过原工作发送明确的验证指令，要求保留改动、不修改源码、不提交。两个操作都由用户触发，发送前核对当前工作版本、执行和报告。

这两种卡片使用带图标的状态、摘要和主操作。文件摘要只引用本轮变更或报告中的文件，增删行数只取完整差异。窄屏从管理菜单查看变更。验证限制直接展示。管理菜单提供「查看原生会话」和关闭工作确认，支持方向键和 Esc。已恢复的原生会话只展示同一会话与回合的公开回复，缺少记录时说明情况。

Worker 原生审批区分命令、文件修改和本轮权限。只有审批原文与本轮执行项的命令完全对应时，才单列工作目录并折叠长命令。请求说明和附加授权保持可见，原文在窄卡内换行。摘要帮助识别操作，批准覆盖整条命令。无法核对时直接显示原文。操作按钮按原生选项回传，只处理所选请求。文件审批仅展开当前轮次与请求条目匹配的改动，未匹配时保留审批原文。

工作卡、前置工作、进度点和总览区分等你批准与等你答复。可从组头定位待处理任务，卡片原位标记。等待卡按需展开依赖详情。待处理时可以展开最近输出，操作留在原卡。原生答复绑定项目、工作、执行、对话、请求和版本，非敏感草稿切组后保留。报告提问默认只答复原工作，用户明确选择才同步给本次下游验收。失败重试沿用原答复和接收方。

工作卡上的「补充」仅指定下一条输入。等待批准或答复时隐藏此入口，已指定的工作出现请求时保留补充草稿，先处理请求。仅宿主接收时显示已接收，根据对应输入的投递记录显示等待、送达、纳入、取消或结果未确认。

结构化报告仅供 SuperAgent 交接与验收。工作卡和已有记录按项目、工作、执行、原生会话和回合定位公开回复。缺少原文时标明 SuperAgent 补充说明，仍呈现需要用户回答的问题、失败和未验证范围。查看结果时记录已读，收起不改变已读状态。

进度点对应工作节点，卡片保留原生提问和审批。完成数跟随宿主状态。连线取自真实依赖，保留查看和定位。[人工决策节点](decision-points.md)直接显示在对应依赖线上，用户在原地作决定，不另开页面或弹窗。在宽屏方案卡或窄屏确认区预选，确认后才交付。暂停、恢复、停止走原流程控制。重新执行或派工版本变化后，旧报告不能充当本轮交付。缩略图只复用匹配同一工作和来源的 Design 缓存。

高保真预览使用 design/superagent/workspace-janus.html，默认打开可重播的启动与待机场景，以本地模拟数据展示工作区，主引擎与 Worker 设置使用工程截图。主引擎显式应用，Worker 自动保存。

本轮编排界面改版先迭代设计图，用户确认 UI 形态后才改应用界面代码。此顺序适用于常驻流程管理、编排显示和决策交互，确认需求不代表已确认设计图。

完整项目快照按工作建立索引。只返回摘要的宿主仍可按卡读取。按项目合并短时间内的调度、环境和流程通知，读取慢时保留一次后续刷新。原文记录、报告和用户操作及时更新。读取期间到达的原生输出逐工作合并，其他卡片仍能接收新结果。
