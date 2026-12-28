---
id: agent-superagent-work-items
role: requirement
state: draft
progress:
  stage: active
  summary: "已支持工作卡、定向补充、执行器协作、跨项目分工和历史续接，可在主对话调整并发上限、Worker 模型和推理强度，其余多事项协作场景仍在完善。"
sources:
  - path: .weave/blueprint/documents/assets/requirements-373a503e.md
    at: 多事项输入与 Worker 协作 · 旧版勾选 32/46
    sha256: 67e07e25c4014c1eb30cfe7b739adf663c84a4059da9641ad902bb9187339e34
inputs:
  - src/shared/superagent.ts
  - src/shared/ipc/superagent.ts
  - tests/unit/superagent-workspace-directory.test.ts
  - src/main/janus/superagent/worker-settings-tools.ts
  - src/main/janus/superagent/worker-task-settings.ts
  - src/main/janus/superagent/worker-settings.ts
  - src/main/janus/superagent/worker-model-catalog.ts
  - tests/unit/superagent-settings-tools.test.ts
  - tests/e2e/desktop-superagent.spec.ts
checks:
  ac-1:
    expect: 开发者通过 Janus 直接提出项目问题，可以形成有项目、目标和范围的修复事项并分派执行。无需配置 PR 或 IM 来源。
  ac-2:
    expect: 一个事项执行期间，Janus 能接收其他问题和状态询问。不同事项的上下文与结果可区分，长时间执行不占住统一交互入口。
  ac-3:
    expect: 用户不选择跟进事项也能发送补充要求，由 Janus 关联正确工作及执行器。重复投递不会重复启动工作，关键目标歧义在对话中澄清。
  ac-4:
    expect: 事项与执行会话分离，切换 UI 不改变执行归属。更换执行实例时保留事项和订阅关系。
  ac-5:
    expect: Inline 上下文有预算，Spill 内容有可读取引用及来源／版本信息。按需读取能找回被截断的必要证据。
  ac-6:
    expect: Janus 展示每项工作的状态、结果和实际验证依据。运行中、正常等待、异常和待人工决定可区分。
  ac-7:
    expect: Watchdog 能识别约定的运行异常，按有限策略处理或交给用户。正常等待不误报，用户停止的事项不自动复活。
  ac-8:
    expect: 再次打开尽量恢复已持久化的工作、对话、结果与未处理输入，不将原运行状态显示为仍在运行，不自动恢复执行或重放旧动作。不承诺恢复进程现场。
  ac-9:
    expect: Janus 为不同分支的并发工作安排明确归属的 worktree，不同 Worker 不因共享检出目录互相切换文件。结果不因 UI 工作区切换写入另一项目。worktree 创建前获得用户同意，现有目录的复用不混淆工作归属。
  ac-10:
    expect: 用户能查看事项、补充要求、停止工作并查看证据。UI 不要求理解 Router、Spill 或内部队列标识才能完成这些操作。
  ac-11:
    expect: MVP 使用 Codex Worker，调度器按可配置的正整数并发上限 N 执行，首版默认 N=2。支持通过配置增加 Worker 数量，无需修改核心调度逻辑。满额排队、释放容量后继续派发。配置为 1、2 及大于 2 时均验证容量约束、工作／环境隔离、补充与停止的正确归属。统一 Janus 对话持续可用，不要求建立或选择事项。跨工作区另行验收。
  ac-12:
    expect: 浏览位置不改变既有工作归属。从 MVP 开始，关键歧义澄清前不向不确定目标派发操作。跨工作区阶段另外验证范围判断，记录目标纠正、工作查找、重复解释次数及错误目录写入情况。
  ac-13:
    expect: Worker 执行期间的补充立即转发至原生运行中输入通道，不默认等整项工作结束。叫停立即请求中断并核对回执。收到、转发、纳入及完成反馈与实际状态一致，不宣称已发生操作可被撤回。
  ac-14:
    expect: 多工作区共用一个对话。左侧查看 A 时可以把工作交给 B、继续 B 的工作或查询整体进度。切换左侧保留草稿和已接收工作的归属。执行目标有歧义时，用户可补充项目名称。 宿主和聊天界面的离线回归已覆盖项目归属、权限收回、歧义草稿和全局查询，真实模型识别效果待实测。目录与权限用例 · 聊天界面用例
  ac-15:
    expect: 各工作区上下文和 Worker 执行记录可区分。后台结果回到原工作区并保留来源提示，不抢走当前对话焦点。全局 Janus 仍能查询整体状态。
  ac-16:
    expect: 原 Worker 已释放后，用户可直接报告旧功能故障。Janus 利用保留的工作记录和当前代码安排后续修复，不要求选择原 Worker，并验证不会因旧上下文覆盖后来开发的功能。
  ac-17:
    expect: 用户提出独立新功能时，Janus 建立新的工作目标并按容量执行或排队。同一工作中的补充可继续原目标。资源回收不丢失必要工作记录、未保存修改和未交付产物。
  ac-18:
    expect: Worker 明确上报 ready 并简述修改、实际检查及未验证项，Janus 显示和保存结果。不从进程退出猜测完成，不额外强制质量验收流程。用户明确关闭与 ready 分开处理。
  ac-19:
    expect: 不同分支的功能工作保留明确的执行目录及版本归属。切换分支不把已有 Worker 静默转到另一分支，同目录活跃执行遇到环境变化时不会继续自动误写。
  ac-20:
    expect: 旧功能在其他分支或集成版本上出现问题时，Janus 核对当前实现及历史修改，明确修复落点。分支合并、重命名或 worktree 回收不被等同于删除全部工作历史。
  ac-21:
    expect: ready 且执行收尾后空闲 30 分钟回收实例。新执行输入退出计时，下次 ready 收尾重新计时，查看卡片／查询历史不重置。运行中、等待审批／回答、有待处理输入或后台操作时不回收。回收保留记录、会话引用、worktree、分支和代码，相关执行反馈可按记录再拉起，无需用户操作恢复。
  ac-22:
    expect: 程序确定性处理与 Janus 语义决策可区分。新消息先保存并固定工作区，同 eventId 重投不重复触发副作用且原待处理事件仍继续处理，相同文本的新事件不被丢弃。已知关联不跳过自然语言意图判断。明确绑定目标的 UI 操作可直接校验执行，关键歧义先澄清。
  ac-23:
    expect: 当 Janus 当前上下文不含旧功能细节时，能从有限候选／明确引用定位入口，再沿消息、工作、Session／报告及代码证据关联读取必要信息。预算、截断和不可用引用有明确反馈。
  ac-24:
    expect: 初始界面与 Island 都能启动同一个 SuperAgent 工作界面。启动后 Island 只显示和打开通知，不收起聊天、不另建 Agent。切换工作区无需重复启动。
  ac-25:
    expect: Janus 规划和管理分支／worktree，用户无需手动选择发送分支。新建 worktree、合并和删除先取得针对明确对象的用户同意，未获同意不执行。补充或再拉起优先复用原环境，ready／回收／关闭不自动清理目录、代码或分支。依赖问题交用户确认，不覆盖未提交修改，不新增专门验收流程。
  ac-26:
    expect: 右侧展示尚存 Worker 的真实状态，回收后移除卡片但保留历史。点击卡片不改变消息归属。原生查看入口后置，不作为 MVP 必需项。
  ac-27:
    expect: 完成、待澄清与异常通知包含来源。后台结果不抢当前焦点。打开通知与定位到工作区是不同动作，普通步骤不逐条打断用户。
  ac-28:
    expect: SuperAgent 主面板延续现有对话模式的消息、输入及交互样式，右侧新增 Worker 状态区。不引入另一套必学的聊天界面，侧栏不阻塞持续输入。
  ac-29:
    expect: 后续多引擎阶段可同时配置 Claude Code、Codex 等 Worker 候选，复用已有安装／登录／模型入口。各 Worker 绑定实际引擎与原生会话，改默认值不迁移既有会话，多引擎可用性与并发分别验证。此条不作为 MVP 完整配置页的验收前提。
  ac-30:
    expect: Worker 来源及工作／执行轮次由宿主关联。普通输出存档并更新工作卡，ready／失败按需交给 Janus，问题转交用户回答。旧实例迟到结果不覆盖新执行，不重新开启用户关闭的工作，自身通知不循环触发新工作。
  ac-31:
    expect: 历史／状态询问不因提及功能而启动 Worker。明确执行反馈可关联 ready 或已回收实例的工作并续用／拉起。已关闭工作须有明确重开意图。判断使用有限候选和必要引用，不以关键词或选中卡片直接定目标，单条多意图可分别处理。
  ac-32:
    expect: 派发前程序复核当前归属、关闭状态与执行实例。异步补充按序保存并立即转发。语义判断或投递失败保留待处理状态，不自动新建替代工作，不虚报生效。上述处理不强制额外分类模型或第三个评估 Agent。
  ac-33:
    expect: 首版受管外部 Worker 通过 MCP 发现并实际调用 `report_work`。启动配置与协作说明不覆盖既有工作流和工具配置。宿主关联有效工作／执行轮次，保存报告后回执并更新 UI。重复汇报不重复产生副作用，连接或保存失败明确反馈，不能仅凭终端已打开认定接入成功。ready 与原生轮次结束分开处理，执行收尾后才释放槽位。
  ac-34:
    inputs:
      - src/renderer/src/components/janus/WorkerQuestionCard.tsx
      - src/renderer/src/components/janus/SuperAgentWork.tsx
      - src/main/ipc/superagent-handlers.ts
      - tests/unit/superagent-work-ui.test.ts
    expect: Worker 提问时，SuperAgent 将问题转交回答界面，由用户回答。答案回到提出问题的工作和对应请求。原生审批仍由用户决定。开启主动思考后，SuperAgent 可提供只读建议和待编辑草稿，不代答、不代批。等待不暂停其他 Worker，该 Worker 可继续的活动遵循原生行为，不绕过被阻塞的操作。
  ac-35:
    expect: CLI 崩溃或 MCP 断开明确显示异常，保留可用记录和未处理输入，首版不自动重试、重启或重放执行。
  ac-36:
    rules:
      - plugins-weave
    inputs:
      - plugins/superagent/src/WeaveSettings.tsx
      - src/main/llm/chat-orchestrator.ts
      - src/main/plugins/session-mcp.ts
      - src/main/janus/superagent/workflow-mcp.ts
      - src/main/janus/superagent/claude-worker.ts
      - tests/unit/weave-plugin.test.ts
    expect: 首版直接下达任务并保留已有原生配置，不强制用户选择或适配框架工作流。SuperAgent 和受管 Worker 的项目知识接入统一使用 Weave，不再接入 WorkflowX。保留项目授权和工作树边界，不新增专门验收机制。用户查看 Worker 汇报后通过继续对话提出反馈。
  ac-37:
    expect: 收起侧栏／离开面板不停止 Worker。“关闭此工作”只停止目标工作并取消其待派发动作，普通事件不复活，明确继续可重开。支持明确的“停止全部”对话操作。停止回执未确认不隐藏仍运行的实例，关闭不回滚代码或清理 worktree／分支。
  ac-38:
    expect: 真正退出 JanusX 时保存记录并停止受管执行。再次打开不自动续跑、不将历史运行状态冒充当前运行。退出不等同于明确关闭全部工作，保留后续继续所需记录。
  ac-39:
    expect: 工作目录、工作卡与原始材料分层。目录覆盖已回收／关闭工作的保留记录，卡片由 Janus／宿主维护且提供原始材料引用。Inline 按 Janus／Worker 职责提供相关背景，长材料先保存再以有界摘要／片段和可读引用呈现。用户无需维护额外记忆文件，补充输入不因摘要更新而延迟转发。
  ac-40:
    expect: 工作卡分开维护宿主事实、用户目标／约束和 Worker 报告来源。新增输入先保存并立即转发，旧摘要未覆盖的输入补入上下文，旧 ready 报告不冒充覆盖新要求。明确替代约束时保留原始引用，有关键歧义则澄清。无可靠原生纳入回执时不能把送达声称为已纳入或已完成，不逐条日志触发额外模型总结。
  ac-41:
    expect: Inline 按已确认优先级组装，首版业务软目标约 8000 tokens、近况起步 4 轮、候选首屏最多 5 项。候选和近况限制不截断可检索历史。关键输入超长时完整保存并提供明确截断／读取入口，相关要求未补齐前不作依赖这些要求的执行决定。
  ac-42:
    expect: 支持按需读取与当前工作有关的材料，普通材料尽量完整返回，超大材料提供可继续读取的分页引用。复用现有工具输出和上下文保护，不设置独立的召回次数与累计阅读额度。必要材料可在实际上下文与宿主预算允许时继续读取。截断、缺失明确反馈，不静默丢失关键要求，不无进展地重复读取同一版本／范围，不把 Janus 的读取策略当作外部 Codex 的总上下文限制。
  ac-43:
    expect: 核心工作记录、原始需求／补充、报告及必要关联不自动过期，不随 Worker 回收删除。大体积原生日志单独限量，原文确实未保存或已不可用时明确说明，不伪造仍可读的引用，不隐式清理代码或 worktree。
  ac-44:
    expect: 召回先使用可读材料重建必要背景。多候选时澄清，明确指向的旧工作未找到时如实反馈，不冒充原工作或暗中新建替代。缺非必要日志可说明限制后继续，缺关键要求不执行依赖缺失信息的操作。不绕过 worktree 同意要求或引入 CLI／MCP 自动重试。
  ac-45:
    expect: 单个活动回答中的连续输入直接纳入本轮，保留原身份与接收／消费状态，不自动另起重复回合。明确未接收可接续下一轮，结果不明保留原文供显式处理。独立提问可临时分叉并行只读分析，各支输出独立，显式停止不等待普通队列。
  ac-46:
    expect: Worker 卡片优先展示终端类型与当前工作，提供独立展开／关闭操作。收起时异常仍及时可见，展开不触发执行或改变输入归属，关闭等待停止确认。
---
# 多事项输入与 Worker 协作

用户可以在执行期间继续补充需求、提出新工作或询问进度。不同事项保留独立的项目、输入、依赖和验收记录。分派前核对目标和授权，有歧义时保留草稿等待用户选择。
