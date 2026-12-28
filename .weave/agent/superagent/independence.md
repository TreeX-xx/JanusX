---
id: agent-superagent-independence
role: requirement
state: confirmed
progress:
  stage: done
  summary: "已完成 SuperAgent 0.1.5 独立构建和六项编排接口，已验证三个插件版本及同进程升级回滚，首次启用需配套宿主，正式签名发布另行安排。"
rules:
  - agent-superagent-dependencies
  - agent-superagent-environments
  - agent-superagent-recovery
  - agent-superagent-worker-dispatch
inputs:
  - package.json
  - plugins/superagent/README.md
  - plugins/superagent/build-dependencies.lock.json
  - plugins/superagent/build.mjs
  - plugins/superagent/manifest.json
  - plugins/superagent/package-lock.json
  - plugins/superagent/package.json
  - plugins/superagent/release.json
  - plugins/superagent/src/coordinator.ts
  - plugins/superagent/src/history.ts
  - plugins/superagent/src/orchestration.ts
  - plugins/superagent/src/planning.ts
  - plugins/superagent/src/recipes.ts
  - plugins/superagent/test/service.test.mjs
  - scripts/plugins/check-superagent-desktop.mjs
  - scripts/plugins/package-mac.mjs
  - scripts/plugins/verify-superagent-build.mjs
  - src/main/ipc/superagent-handlers.ts
  - src/main/janus/superagent/desktop-chat-turn.ts
  - src/main/janus/superagent/desktop-service.ts
  - src/main/janus/superagent/parallel-activities.ts
  - src/main/janus/superagent/parallel-plan.ts
  - src/main/janus/superagent/plugin-orchestration.ts
  - src/main/janus/superagent/removal.ts
  - src/main/janus/superagent/work-group-plan.ts
  - src/main/janus/superagent/work-group-results.ts
  - src/main/janus/superagent/work-groups.ts
  - src/main/janus/superagent/work-history.ts
  - src/main/llm/chat-orchestrator.ts
  - src/main/plugins/native-process.ts
  - src/main/plugins/native-service.ts
  - src/renderer/src/components/janus/WorkContinuity.module.css
  - src/renderer/src/components/janus/WorkTimeline.tsx
  - src/renderer/src/i18n/locales/en/janus.json
  - src/renderer/src/i18n/locales/zh-CN/janus.json
  - src/shared/work-continuity.ts
  - tests/e2e/desktop-superagent.spec.ts
  - tests/e2e/superagent-plugin.ts
  - tests/unit/conversation-topics-ui.test.ts
  - tests/unit/plugin-native-service.test.ts
  - tests/unit/superagent-continuity.test.ts
  - tests/unit/superagent-parallel.test.ts
  - tests/unit/superagent-plugin-lifecycle.test.ts
  - tests/unit/superagent-plugin-orchestration.test.ts
checks:
  package:
    proof:
      basis: 96937f205a9233884f732fc258d6781c4636391308d672640943f8871314caf1
      method: "在 macOS arm64 运行 plugins:superagent:verify 并导出 0.1.5 源码。另建空目录解压，用 npm ci --offline --ignore-scripts 安装，再运行 npm run check。类型、清单和两项真实子进程测试通过，两次服务文件与桌面测试包的 SHA-256 均为 71e444f00782f3d103ef7d64228586c0a82841cbfa769ecf8d429c84bb358efb。"
      result: pass
    expect: 插件在仓库外使用独立依赖锁和公开 SDK、UI 归档完成安装、类型检查、构建、清单检查及原生进程验证。导出的源码可在没有 JanusX 源码的目录复现服务文件。
  swap:
    proof:
      basis: 95ac3192c8c68d328fb306e203e109ea0b093115dec37205580f74272075155c
      method: "用改动前的 0.1.4 源码和独立构建的 0.1.5 在测试 Electron 中升级再回滚。另用 0.1.5 与仅在临时目录修改过检索别名和复核目标的测试包双向切换。核对进程号不变、旧选择失效、新操作只生成待审计划，回滚恢复原结果，停用和卸载后原文可读。"
      result: pass
    expect: 同一桌面进程可升级和回滚两个行为不同的签名包，检索与历史操作随包变化。保留原始记录，拒绝过期选择，换包本身不派工。
  history:
    proof:
      basis: 6cb5ff91653c77e31edc06477ae7cfadb17b08dd81c4550b7b99e9ac442b33b2
      method: "superagent-plugin-orchestration 核对字面匹配、原文不随请求发送、未跑检查优先、重复和越界索引被拒。superagent-continuity 验证同名项目、撤权、过长交接、当前约束、跨项目只共享明确材料，以及 A 经 B 回到 A 时保留工作区改动并限制报告接收方。"
      result: pass
    expect: 插件可调整字面检索、排序和续接摘要选择。宿主按授权范围读取记录，复查来源和版本，保留约束，限制跨项目共享，拒绝越界材料。
  plans:
    proof:
      basis: c8c51682d28fc736cd1186a236d8a65d4804d82b15a2a5475623a5fb8b1992b2
      method: "superagent-plugin-orchestration 核对冲突、显式测试优先、伪造依赖、逆序验证、传递阻塞和长链优先。superagent-continuity 注入越过未完成依赖的批次，核对零启动、持久中断及用户恢复后只运行一次。桌面验证并行开发和跨项目交付后才进入下游。"
      result: pass
    expect: 插件安排并行依赖和工作组就绪顺序。宿主保留已声明依赖、目录冲突保护、最终验证和交付条件。错误批次不派工，修复后可经用户确认恢复。
  recipes:
    proof:
      basis: b2f31dedd8d3f112be659287ddc6cd0f4240c104b847d69d00017b1edc499109
      method: "conversation-topics-ui 实测英文切中文、390 像素宽度、更换定义、过长输入和只回传操作引用。superagent-continuity 拒绝伪造版本、后端和目录覆盖，确认前无执行，第一步修改文件并提交报告后才复核。插件操作列表出错时仍可查阅历史证据。桌面从历史详情预览两步，取消后模型及 Worker 请求数不变。"
      result: pass
    expect: 历史详情按插件提供的本地化操作展示。用户先看完整计划再确认执行，修复交付后才复核。过期、伪造及跨范围请求被阻止，操作读取失败时保留历史证据。
  lifecycle:
    proof:
      basis: 556ded47f08bef139c162247395b43bb0a53504e885d60b1c61935f0c0087372
      method: "plugin-native-service 验证能力声明快照、进程崩溃和迟到回复。superagent-plugin-orchestration 注入旧接口、错误版本和操作、超时、取消和实例切换，核对已声明能力失败时不回退。superagent-plugin-lifecycle 在插件无条件同意时验证宿主仍阻止暂停或缺依赖的启动。"
      result: pass
    expect: 宿主按激活实例识别能力。未声明接口的插件保留原有功能。已声明但出错、超时、取消或退役时不得静默改走其他派工路径。插件不得放行受阻的启动。
  execution:
    proof:
      basis: 79befbaa9c678b8b8af12442557a749354a096e7e3aaa80ed6600754009958c5
      method: "在 macOS arm64 用本机 Codex 和本地模型应答，经测试签名载入 0.1.5 和改动前的 0.1.4，另通过插件目录安装 0.1.3。逐版断言实际启用版本，核对 Island、跨项目、普通对话、长输入、分工预览、并行验收、提问交接、命名流程恢复和设置九个桌面场景。"
      result: pass
    expect: 在桌面环境验证新插件的并行执行、跨项目依赖、历史预览、恢复、设置与停止流程，确认旧插件仍能工作。
---
# SuperAgent 插件独立升级

用户希望以后只更新插件包就能获得编排规则的改进。首轮在桌面建立稳定接口，再把[并行处理](parallel-processing.md)与[历史续接和多项目协作](continuity.md)的可变策略交给官方插件。保留现有工作编号、历史存储和执行权限。自主派工、常驻 Watchdog、蓝图 Plus 和 Weave 的深度联动仍属后续方向。

## 升级范围
<!-- weave: architecture id=scope -->

首次启用需要包含接口的新 JanusX 构建和 SuperAgent 0.1.5。早期桌面即使能加载新版包，也不会调用新能力。新桌面安装未声明接口的旧插件时，沿用原有实现。候选版本、测试签名和本地构建都不代表正式发布。

| 可以随插件更新 | 由 JanusX 负责 |
| --- | --- |
| 对话派工提示、检索别名与权重、交接材料优先级 | 用户意图、授权项目、历史原文、版本与隐私核对 |
| 并行依赖编排、就绪批次及优先顺序 | 路径冲突、依赖有效性、真实交付、容量、Worker 启停和原生审批 |
| 现有模板支持的中英文历史操作和后续步骤 | 原生界面、输入归属、计划确认、存储、IPC 与引擎接入 |

## 决策协议和故障处理
<!-- weave: decision id=protocol -->

已验证包的 native.methods 声明 orchestration.decide。宿主在激活实例内锁定方法集，发送版本 1 和操作输入，五秒内只接收版本、操作与结构都匹配的回复。六种操作为 instructions、history.search、history.material、history.recipes、plan.order 和 group.advance。原生服务依赖签名及显式授权，协议校验不提供操作系统沙箱。

历史检索传递查询词，材料选择传递计数和检查状态。图规划只传步骤序号、依赖、角色、冲突和可调整标记，工作组推进只传状态和依赖。宿主保留原文和路径，验证图无环、写入冲突已隔离、显式依赖未被删除。就绪时优先较长依赖链。A 项目经 B 回到 A 时沿依赖链核对 A 的最近交付目录，只共享直接上游的证据。

「修复并复核」由插件声明。界面回传操作标识、定义摘要和语言，宿主重新读取定义，绑定当前项目并展示各步目标。用户确认后才执行，复核步骤等待修复交付。模板中的只读要求属于工作指令，权限仍由宿主控制。换包不会改写已保存的计划。历史操作读取失败时保留记录，推进决策错误时工作组中断，恢复前重新核对回执。

## 开发与发布
<!-- weave: architecture id=delivery -->

仓库根目录运行 `npm run plugins:superagent:verify` 可在隔离目录用公共归档构建和测试。追加 `-- --export-to=./superagent-source` 可导出独立开发目录。导出后可用 `npm ci --ignore-scripts` 和 `npm run check` 在仓库之外开发。SDK 或 UI 发生预期变化时先核对发布内容，再更新依赖锁。

`npm run plugins:superagent:check` 使用独立测试配置和临时签名，比较同一宿主更换前后检索命中、复核步骤、失效选择和回滚结果。配置本地 Codex 可执行文件后可附加 `-- --with-worker`。测试使用本地模型应答，不能据此推断在线模型的选择质量。正式分发沿用单插件签名和目录发布流程，发布前要确认面向用户的宿主已经包含接口。
