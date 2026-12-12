---
{
  "schema": "harness-note/2",
  "id": "ec7c6199-3c36-49b4-9b41-d06c3e11e724",
  "kind": "idea",
  "lifecycle": "proposed",
  "created": "2026-10-09",
  "updated": "2026-12-12T05:24:58.733Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/c1c04881-a2fb-430f-bc26-528027d0e5cf",
  "tags": ["personal-memory","persona","workbench"],
  "relations": [
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/51526e9f-b473-4f21-aa81-c70dd8654531"}
  ]
}
---

# 个人记忆的采集架构与画像工作台

## Intent

个人画像已拆成按需安装的官方插件，承接原工作台、右栏、设置、处理队列和旧个人数据导入。本次重构准备优先研究采集。Janus 需要从内置对话和不同 Agent 终端取得用户实际提交的消息，并能从一条个人记忆查回支持它的原话。以下接入方式与实施顺序是设计提议。[插件化决策](personal-profile-plugin.md) · [插件化交付与实测](personal-profile-plugin-migration.md)

## 当前范围已确认

用户已确认个人画像只采集本人实际提交的输入，覆盖 Janus 内置对话及所有已识别的 Agent 终端。开启画像后自动接入，后续识别的终端也纳入，用户无需逐个安装 Hook。个人记忆归用户私有，项目 Note 和工程审核归蓝图。此前蓝图阶段完成了必要拆分与兼容，本次细化个人侧的采集方案。[产品归属](../blueprint/product-direction.md) · [蓝图交付计划](../blueprint/evolution-roadmap.md)

## 现有实现

内置个人聊天在回合成功收尾时取最后一条用户消息，以请求 ID 标记来源。挂工作区时收尾只记用户的近期事件，无工作区时还会把助手回答保存成观察。取消会提前返回。发送端已经携带用户消息 ID，重试沿用它，编辑也会沿用它并更改正文。这个身份比每次模型请求的 ID 更适合追踪同一次提交及其修订。[发送、追问与编辑](../../../src/renderer/src/components/janus/useJanusChat.ts) · [聊天收尾](../../../src/main/llm/chat-orchestrator.ts) · [个人观察与近期事件](../../../src/main/knowledge/user-turn-capture.ts)

终端与工程习惯采集受插件授权和 `inferEngineeringHabits` 控制，后者默认关闭。开启时宿主仍会转发含 `raw` 的 Hook 载荷。插件的 `CaptureInbox` 在持久化和重放时筛选用户角色，但现有转录补读先组装整轮，并要求其中已有助手消息。只有状态信号的来源因此可能漏掉已提交后中断的输入。显式「记住」另有经审批的工具入口，工具生成的文字带有独立来源，并进入待处理队列。[终端分发](../../../src/main/personal-profile/terminal.ts) · [转录读取](../../../src/main/sessions/knowledge-transcript.ts) · [采集收件箱](../../../src/main/knowledge/capture-inbox.ts) · [显式保存](../../../plugins/personal-profile/src/agent-tools.ts)

## Open Vetta 的会话记忆

Open Vetta 在 Claw 的 IM 网关会话中显式开启记忆模式。每次创建会话运行时，系统读取一份有长度上限的 `MEMORY.md` 快照用于提示词，JSONL 保存会话，每日 `JOURNAL.md` 供按需回看。长会话在压缩前整理即将移出上下文的消息，短会话则在用户执行 `/new` 时也有一次整理机会。[记忆设计与流程](https://github.com/openvetta/open-vetta/blob/8c8c39a55c709fd43ab72c367ce070fdc5d35634/docs/memory-docs.md) · [设计取舍](https://github.com/openvetta/open-vetta/blob/8c8c39a55c709fd43ab72c367ce070fdc5d35634/docs/adr/0009-im-gateway-memory-rollover-and-dated-worklog.md)

Vetta 的提取器同时读取用户与助手文本，去重和预算检查后可直接追加长期条目。JanusX 可以借用整理时机。提交时先保存用户证据，压缩或结束会话时让后台队列补处理尚未整理的输入。长期画像从手动资料、已确认事实及可靠的自动生效习惯生成，近期事件按需召回。若缓存画像快照，用户纠正、遗忘或撤回来源后应立即使旧快照失效。[Vetta 提取器](https://github.com/openvetta/open-vetta/blob/8c8c39a55c709fd43ab72c367ce070fdc5d35634/packages/coding-agent/src/memory/ai-memory-fact-extractor.ts) · [Vetta 写入语义](https://github.com/openvetta/open-vetta/blob/8c8c39a55c709fd43ab72c367ce070fdc5d35634/packages/coding-agent/src/memory/memory-flush-service.ts) · [JanusX 个人召回](../../../src/main/knowledge/user-recall-service.ts)

## Hook 采集与自动接入

建议宿主向画像插件交付可以确认作者和完整性的用户消息。只有状态的 Hook 交付会话与消息定位符，供稍后补读。宿主检查该来源的采集授权，复用现有会话级 Hook 和结构化事件。读取器在来源端只取本人提交的文本，滤除系统注入并脱敏，然后交给插件的私有收件箱。插件负责重试、证据、候选和画像，采集本身无需模型。[宿主接口](../../../src/main/personal-profile/port.ts) · [队列](knowledge-pipeline.md) · [会话级 Hook 接入](../terminal/cli/terminal-hook-launch-isolation.md)

| 来源 | 已有的输入依据 | 建议的接入方式 |
| --- | --- | --- |
| Janus 内置对话 | 普通发送、流式追问各有消息 ID，重试复用原 ID | 在宿主接纳提交时采集本人原文。追问撤销、同 ID 编辑和重试分别处理，个人与项目对话保留各自授权。 |
| Claude Code、Codex | 原生 `UserPromptSubmit` 事件，各自的转录读取器 | 从原生提交字段取完整文本、绑定会话。通用通知的 `message` 可能来自多个字段，缺少可归因正文时按消息位置补读。[Hook 载荷](../../../src/main/notifications/agent-hook-client.ts) |
| Janus CLI | 原生提交 Hook 带会话 ID，发送器会截短长消息 | 以提交标记定位原会话记录。长提示末尾可能有否定或例外，取得完整输入后再提取。[Janus 原生接入](../terminal/cli/janus-pi-hook-management.md) |
| Pi | 普通启动 Hook 只报状态，双模式扩展有消息事件 | 双模式优先取已绑定的提交。普通终端有明确会话文件时从新增记录取用户文本。[Pi Hook](../../../src/main/notifications/agent-hook-config.ts) · [Pi 消息扩展](../../../src/main/terminal/pi-extension.js) |
| OpenCode | 会话状态事件，按会话读取的 SQLite 消息 | 用事件定位会话和工作区，自上次已处理的位置读取新增用户消息。归属含糊时记录缺口。[OpenCode 读取器](../../../src/main/sessions/knowledge-transcript.ts) |
| DSH、AGY | DSH 双模式扩展的 `user/message` 有用户来源和消息 ID。AGY 托管对话有提交文本。现有个人转录读取器尚未覆盖这两个引擎 | 优先接结构化事件。分别验证原生终端与托管对话，按模式显示覆盖情况。[DSH 事件](../../../src/main/terminal/dsh-extension.js) · [AGY 提交](../../../src/main/terminal/agy-conversation.ts) |

画像开启时及发现新来源时检查接入能力，沿用已有用户 Hook 和启动配置。需要重新启动该终端才能生效时显示「下次启动生效」。对仅由历史列表发现的外部会话，建议在授权来源中从启用时的位置向后读取。缺读取器、缺权限或无法核对作者时显示原因。只有在对应模式取得可验证用户输入后，才显示「已接通」。[会话发现与历史来源](../sessions/records/module.md) · [引擎能力](../../../src/main/notifications/agent-engine-capabilities.ts)

## 一条输入怎样形成可用记忆

证据进入插件后的条目类型、生效条件，以及个人 Chat、画像工作台和用户选定的外部读取方分别需要什么，见[个人记忆模型与功能用途](personal-memory-model.md)。下文说明采集端需要提供的依据。

1. **提交与归因。** 每条证据保留来源实例、引擎、会话、原生消息 ID 或稳定位置、提交时间、适用工作区、脱敏原文与修订。宿主以实际提交事件核对作者，排除代发的任务指令、通知、工具结果和助手摘要。模型随后失败或中断时，已接纳的用户输入仍然有效。
2. **落盘与补读。** 同一提交从 Hook、对话视图和转录到达时，共用一个来源 ID，证据保存成功后才推进游标。没有公共 ID 时选用一个权威来源，其他通道只唤醒补读。相同文字分两次提交仍是两条事件。编辑产生新修订，撤销或遗忘使旧候选和积压重试失效。临时读取失败只保存定位与原因，恢复后有界重试。停用插件时终止采集、处理与召回，在途写入复核授权，保留已有数据与共享状态 Hook。[收件箱](../../../src/main/knowledge/capture-inbox.ts) · [持久补读与撤回](../../../src/main/knowledge/transcript-recovery.ts) · [分域控制](memory-domain-controls.md)
3. **提取与使用。** 候选携带支持它的原话和适用范围。“以后默认用中文”可以进入个人偏好待审。“这个仓库的文档用中文”只适用于当前项目。引用他人的偏好或单独回复“按上面做”都缺少支持长期画像的本人陈述。明确确认的事实与满足可靠性判据的重复习惯参与画像，用户可以事后纠正。外部读取方只接收用户选定并适用的工作偏好。近期事件沿用独立保留期。关闭自动积累时，用户仍可显式要求「记住」，由工具生成待审条目并标明来源。[证据归因](../../../src/main/knowledge/memory-evidence.ts) · [个人设置与审核](memory-domain-controls.md)

## 首轮实施与验证建议

首轮选择内置 Chat、Claude Code 和 OpenCode，分别验证直接提交、带正文的 Hook 和按会话补读。各阶段的依赖、实施入口、覆盖扩展与验收场景见[个人记忆采集重构实施计划](personal-memory-refactor-plan.md)。

## 工作台与审核建议

现有个人工作台已能查看资料、搜索、审核和纠正记忆。建议候选详情并列呈现拟记住的内容、用户原话和适用范围，保留确认、拒绝、纠正与遗忘。设置页可按来源展示接入状态，分别控制采集、对话使用和保留期。若个人审核与蓝图共用右侧入口，各自维护计数与操作，个人审核继续独立工作。[已有界面与职责](personal-profile-plugin-migration.md)

## Open questions

旧设置如何迁移到「开启即接入」仍需确定。建议尊重已有的关闭选择，重开默认从当时的位置继续，只恢复停用前已获准的未完成项。脱敏原文独立保留多久、到期后审核页面能展示哪一级依据，也需和用户可见行为一起确定。原有近期事件的默认 60 天仅适用于该类事件。[现有设置](../../../src/shared/personal-memory-settings.ts)

首版优先支持跨项目或终端复用选定偏好。可靠习惯自动生效的具体判据、外部使用范围的选择方式仍待细化。后台整理频率及工作台布局可结合首批样本继续调整。现阶段保留来源查看、人工确认、纠正和遗忘，既有数据迁移边界见[模块入口](module.md)。
