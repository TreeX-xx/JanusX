---
{
  "schema": "harness-note/2",
  "id": "414855d4-fbd4-45b8-bf80-27814f324a35",
  "kind": "decision",
  "lifecycle": "accepted",
  "created": "2026-11-30",
  "updated": "2026-11-30T17:58:36Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/95ec5f71-33e3-4f71-aa05-d3e725c33b10"
}
---

# 圆桌插件和会议执行

## Problem

早期圆桌随桌面静态导入。每轮重新编译一张单节点的 LangGraph，实际讨论顺序仍由模板循环控制。多场会议共写一份日志，每个事件都附带快照。迟到的写入可使恢复结果倒退。

## Decision

用户在插件中心启用 `official.roundtable` 后，可以在展开的 Janus Island 里切换聊天和圆桌。包内的 JSON 定义席位、阶段顺序和每个阶段的模型指令。宿主执行这些阶段，管理模型、已注册工作区和会议记录。首版使用声明式包，当前五个阶段只需顺序执行，同阶段的多个席位可并发。[插件声明](../../../plugins/roundtable/manifest.json) · [讨论流程](../../../plugins/roundtable/src/workflow.json) · [执行器](../../../src/main/roundtable/runtime.ts)

安装与启用沿用插件管理器的签名、兼容性和授权流程。恢复注册表时，纯圆桌包只提供入口元数据。首次使用会复核安装内容、身份、摘要和授权，再解析流程。重叠请求共享同一次激活。最后一个请求结算后释放流程和会议对象。执行器和岛内面板分别是桌面构建的按需代码块。已经载入的 JavaScript 模块由模块系统缓存。[插件生命周期](../../../src/main/plugins/roundtable-workflow.ts) · [IPC 入口](../../../src/main/ipc/roundtable-handlers.ts)

模型权限允许一轮内多次调用 Janus 默认模型。附件读取有独立授权，只接受该场选中的工作区 ID，宿主从注册表解析目录。工作区移动后需要重新开会并选择附件。停用、重载或退出会撤销活动授权，取消模型请求，阻止后续阶段，并保存已完成的发言。普通议题可以全程不附加文件。[模型适配](../../../src/main/roundtable/model-agents.ts) · [会议服务](../../../src/main/roundtable/service.ts)

## Alternatives considered

原生插件可以承载自定义代码，需要额外管理进程、模型代发和工作区授权。当前阶段和席位都能用有界 JSON 描述。声明式包保留独立分发，也允许宿主复用现有 AI SDK 和文件访问策略。未来出现独立可执行逻辑、分支调度或分支恢复时，可重新比较原生服务与图运行时。

## Consequences

### 会议记录与恢复

岛内发起会议时，首轮开始事件落盘即可返回会议 ID。用户收起 Island 后，已获授权的当轮可以在后台完成。继续请求的 ID、轮次和补充内容进入同一条事件。重发同一 ID 和内容返回当前会议进度，改用其他内容会报冲突。中断和全员失败有独立状态。打开记录只恢复数据，下一次模型调用由用户主动发起。

每次发言都绑定轮次、阶段、席位和来源事件。模型显式引用的发言 ID 可定位到被引用的卡片。读取文件的引用只随实际调用工具的发言保存。主持人的判断进入待验证状态。旧记录沿用当时的状态和标识。实时执行和重放使用同一归约器生成发言卡、共享条目和会议纪要。[事件与状态](../../../src/shared/roundtable/state.ts)

每场会议单独顺序追加事件。工作区上下文单独保存，完成阶段性总结、结束、失败或中断时原子更新检查点。恢复只需读取检查点和之后的事件。首次打开旧会议仍支持共享 JSONL、上下文边文件和原有产物草稿。继续写入时把该场旧记录迁入专属日志，原日志留存。停用和卸载保留宿主管理的会议记录，重新启用后可以继续。[日志与检查点](../../../src/main/roundtable/store.ts) · [产物修订](roundtable-artifact-bundle-s5.md)

### 开发和发行

本地运行 `npm run build --prefix plugins/roundtable` 后，可在插件中心开启开发模式，导入 `plugins/roundtable` 并启用。官方发行使用现有的 JXP 签名和目录流水线。开发导入和隔离测试密钥用于本地验证。[打包入口](../../../scripts/plugins/package-mac.mjs) · [签名分发与撤销用例](../../../tests/unit/plugin-distribution.test.ts)
