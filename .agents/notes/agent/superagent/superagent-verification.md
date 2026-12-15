---
{
  "schema": "harness-note/2",
  "id": "bb19f25e-9321-44e6-9184-e3bd643f92a6",
  "kind": "note",
  "lifecycle": "accepted",
  "created": "2026-11-06",
  "updated": "2026-12-12T17:19:10.005Z",
  "class": "architecture",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/9e09b6ee-a381-4368-94eb-1c5e5b58a9c7",
  "relations": [
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/f818911a-9077-46c0-9117-8e1fc1298eb3"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/1a7fc604-93b2-4f99-91eb-c0d9f57616ba"}
  ],
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"tests/e2e/desktop-superagent.spec.ts","role":"test"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"tests/e2e/desktop-superagent-live.spec.ts","role":"test"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"tests/unit/superagent-routing.test.ts","role":"test"}
  ]
}
---

# SuperAgent 一期验收证据与限制

## 验证范围

本页记录 2026 年 11 月 SuperAgent 一期验证，按[需求编号](requirements/janus-superagent.md)区分机制测试、真实原生进程和真实模型。后续变更由[模块入口](module.md)关联的设计维护。Windows 测试包只证明构建时的交付范围。

原始记录可在 Git `fed506c40eb46dbf8d7180ceb7c336448481341e:.agents/notes/agent/superagent-verification.md` 逐项复核。

## 场景和需求对应关系

受控的 Gemini 与原生 Codex 场景验证了创建小功能、运行 Node 断言与汇报。只查询历史时执行次数保持不变，随后补充需求继续原工作并再次验证。协议夹具另测了身份、容量、审批和生命周期。该轮完整桌面回归仍有旧插件页与备忘录布局断言未通过。

| 固定 AC | 对应检查与证据位置 |
| --- | --- |
| 1–4、10、17、22、31、32 | `superagent-routing` 的同一 Janus 工具、当前输入／已读工作卡约束、歧义／历史只读、重复与过期决定；桌面正常对话、运行中问答与继续 |
| 5、23、39–44 | `superagent-context`、`context-environment`、`persistence`、`worker-mcp` 的预算、引用／版本／页范围、长原文、缺失反馈及未覆盖输入；真实 Codex MCP 分页 |
| 6、24、26–28 | Worker 组件 5 项工作／可扩展容量／分页待决策；桌面折叠、调宽、窄窗、终端输入、草稿、Island 阅读与定位 |
| 7、8、16、21、35、37、38 | `superagent-lifecycle`、`codex-managed-recovery`、`app-shutdown`、原生运行与桌面退出重开；30 分钟回收使用可控时钟 |
| 9、11、12、19、20、25 | `superagent-environments`、`scheduling`、`routing` 的 N=1／2／4、真实 Git 目录隔离、占用／身份复核、审批失效、合并／移除及保留分支 |
| 13、18、30、33、34、36 | `superagent-workers`、`worker-permissions`、`native`、`codex-managed-decisions` 和真实 Electron／Codex／MCP 检查 |
| 14、15、29 | 跨工作区完整语义验收、多引擎阶段，继续后置；不因基础隔离与通知来源已实现而勾选 |

## 复查方式

常规入口为 `npm run verify`。实际 Windows Codex 用环境变量 `JANUS_SUPERAGENT_CODEX_BINARY` 指向选定二进制；未提供时原生测试会明确跳过，不能当作通过。原生 MCP 集成需要当前构建的 `artifacts/build-check/main/worker-mcp.js`，桌面使用 `out/main/index.js`。

受控真实模型场景为 `desktop-superagent-live.spec.ts`，只有明确提供 `JANUS_SUPERAGENT_LIVE_CONFIG`、`JANUS_SUPERAGENT_LIVE_CODEX_HOME` 和上述二进制才运行；`JANUS_SUPERAGENT_LIVE_MODEL` 仅覆盖隔离副本里的 Janus 模型。用户指定使用 `gemini-3.8-flash`，Worker 沿用所选原生 Codex 账户。测试复制配置到隔离 profile 和 Codex home，保留本机连接所需代理，只向模型提供临时的 greet 小功能仓库。原配置不写回；结束清除测试的凭据及原生配置副本。只回答已授权的宿主 MCP 工具权限，任意模型问题不自动代选。

临时仓库／计划 worktree 的原生文件夹信任由测试在隔离 Codex 配置中预置，产品仍遵守已有原生信任检查；具体 Git 创建批准另由界面完成。这不是产品替用户修改全局信任。验收目标为真实开发、实际 Node 测试、只问历史不执行以及继续同一工作，不能据此推导一般语义归属准确率。

## 存储与兼容性

首版 Git 操作必须逐项获准。后续[调度账本](superagent-scheduling.md)已更新到版本 2，旧引擎不支持新记录。应保留原数据和错误信息，避免降级写回或自动重放结果未知的操作。共享引擎由仓库中的[固定归档](../../../../vendor/janus-agent/)提供。

## 验证限制

首批验证覆盖 Windows 受管 Codex 和指定供应商的小型场景。跨项目归属、多意图、旧分支修复和其他引擎仍需各自的真实场景。原生 CLI 或模型缺失时跳过的测试不计为通过。界面和安装包的验证范围也不能替代实际交付验收。

### 长期使用与原生审批（2026-12-12）

- `conversation-topics` 连续直投 120 条，保留失败与成功消息身份，随后在另一个项目发起新输入。两个项目交替 110 次后恢复，第一个项目续聊只带回该项目与公共历史。`janus-chat-store` 覆盖 142 条记录、无换行和残缺尾行、重复保存、整理失败重试及最新修订损坏时的回退。
- `conversation-topics-ui` 在 Chromium 中恢复 104 条已结束话题和 1 条未完成输入，首屏挂载 41 条，展开两次可查看全部。恢复不自动发起模型调用。`superagent-work-ui` 覆盖中英文 Claude 二选一、断连禁用、执行和审批身份及 Codex 本轮权限。启动动画保留。
- 在 Apple Silicon macOS 上使用独立临时目录、本地模拟模型服务与实际 CLI。`claude-macos-dialog-cli` 和 `claude-worker-native` 覆盖审批拒绝、转交终端、迟到点击、批准后才写入、拒绝后文件未创建、进程退出与续接。`darwin-managed-codex` 覆盖只读和可写两种执行与续接，审批范围另由协议与界面测试验证。`agy-conversation-cli` 覆盖原生提问与重启，审批身份由 `agy-control` 验证。
- OpenCode、Pi 和 DSH 仅验证适配或共享问答协议。此次未在 Windows、真实云模型或用户安装版进行验证，未测长期内存曲线。真实模型对多意图、同名工作和跨分支修复落点的判断仍需验收。

## 真实使用故障补充

2026-11-08 排查设置扩展任务时核对到：首次回复 41 次工具调用，第 40 次才 work_route；实际分派因嵌套 worktree 被拒绝，工作输入保持 pending，无执行或报告。继续后的回复又有 40 次工具调用并触顶。目标主 checkout 与本探索工作树的代码不同，且入队前拒绝没有形成右侧可展示的调度项。详细证据和推断边界归[可靠性讨论](ideas/superagent-harness-reliability.md)。这暴露了现有有限场景验收未覆盖的路径，不撤销历史实际通过结果，也不表示整体生产可靠性已获保证。

同轮 Main 运行 `npx vitest run tests/unit/agent-max-steps-config.test.ts tests/unit/superagent-environments.test.ts`，2 文件、26 项通过。这些测试验证现有行为，没有覆盖并修复本次完整故障链；本次未执行新的桌面／真实模型回归。

## 上下文压缩恢复（2026-11-16）

摘要生成与验收使用同一独立预算，桌面聊天和原生插件Agent传递maxOutputTokens及finishReason。共享引擎兼容已知中文章节；空输出、缺章节、估算超长、生成截断分别诊断，最多带具体反馈纠正一次。只在全部批次通过后保存检查点，失败保留原文和上次成功检查点。选择历史时核算引用及最小摘要空间；无法释放必要空间则报告容量明细。当前设计与交付边界归[上下文决策](superagent-context.md)。

## 连续输入触发并行（2026-11-16）

用户澄清并行由上一轮未结束时的连续输入触发，替代空闲输入拆分计划。空闲普通发送直接续聊；运行中先判断同一问题与独立问题，再投递steer或加入并行组。只有一路运行也需要判断，显式分支目标与Worker直投免判断。依赖多路结果的请求独立返回wait并保留等待关系；主进程拒绝无候选路由。当前规则归[界面决策](superagent-interface.md#多输入话题与调度)。

## 四路分屏与双路径补充（2026-11-15）

按用户确认的Bubbles HTML接入真实会话。39项`conversation-topics-ui.test.ts`浏览器回归通过，覆盖真实四路请求与2×2几何、单输入框、横纵调宽、共享原文与历史、四路位置／草稿恢复、显式目标优先、取消指定后的自动归属、部分完成、窄窗标签、加载收回及独立四卡。无阅读交互时自动回流；自动合并过程中开始阅读会保留分屏。新增完成分支续聊后回复保持展开的断言及相关三项复跑通过。源码角色、工具和输出都由真实组件及事件驱动，未引入HTML固定计时状态。

## 回复与汇报开合（2026-11-14）

回复保留原生details和历史开合状态，以details-content插值高度；对话汇报复用useAnimatedOpen，在退出结束后卸载阅读器。两者均使用220 ms过渡，支持快速反向和减少动态效果。汇报退出期间立即禁用交互；放大的dialog先关闭再归焦，避免延迟卸载挡住原入口。当前规则归[界面决策](superagent-interface.md)。

## Gemini 工具声明兼容修复（2026-11-14）

Vertex AI 曾拒绝工具声明中的数值枚举。把 maxRepairRounds 描述为有上下界的整数，运行时仍只接受 0 或 1，并拒绝缺失值、字符串和小数。设计见[工作上下文](superagent-context.md)。该修复针对工具声明的兼容性，单独验证模型连接和执行结果。

## 双模式输入框落地（2026-11-13）

按用户确认更新普通对话 AgentComposer 与 SuperAgent 根输入框的圆角、字体、表面、灰色分割线、框外快捷提示及发送／停止布局。原生模型菜单移除对号，保留选中底色、字重和 aria-selected。SuperAgent 保留纯模型选择、上下文和 # 引擎 / @ Worker 操作，不加入推理强度；Worker 定向投递、文件引用、异步守卫与普通 Island 的原行为保持。

## JanusX 切角字标更新（2026-11-13）

切角字标替换了加载页的底形、填充面与扫描遮罩，保留原比例、时序和恢复条件。Tab 及启动入口仍显示双眼图标。

## JanusX 加载字标首批落地（2026-11-13）

启动时使用 JanusX 字标与扫描显现，切换工作状态时继续按实际恢复条件显示。回复形象、工作调度与普通对话不受加载动画影响。
