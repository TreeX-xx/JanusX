---
progress:
  stage: done
  summary: "已交付回答换轮接续、满额排队与明确共享的原文交接。Codex 和 Claude 本机命令行搭配本地模拟模型验证通过。预设决策及常驻流程的验收和返修沿用本次决定与要求。"
id: agent-superagent-handoff
role: requirement
state: confirmed
rules:
  - agent-superagent-dependencies
  - agent-superagent-worker-dispatch
  - agent-superagent-recovery
  - agent-superagent-context
inputs:
  - package.json
  - package-lock.json
  - vendor/janus-agent/manifest.json
  - vendor/janus-agent/superagent-handoff.patch
  - plugins/blueprint/package.json
  - plugins/blueprint/package-lock.json
  - plugins/blueprint/build-dependencies.lock.json
  - src/main/janus/superagent/service.ts
  - src/main/janus/superagent/workers.ts
  - src/main/janus/superagent/scheduler.ts
  - src/main/janus/superagent/desktop-service.ts
  - src/main/ipc/superagent-handlers.ts
  - src/renderer/src/components/janus/WorkerQuestionCard.tsx
  - src/renderer/src/components/janus/SuperAgentWork.tsx
  - src/renderer/src/components/janus/WorkerTile.tsx
  - src/renderer/src/components/janus/SuperAgentWork.module.css
  - src/renderer/src/i18n/locales/zh-CN/janus.json
  - src/renderer/src/i18n/locales/en/janus.json
  - tests/unit/superagent-routing.test.ts
  - tests/unit/superagent-workflows.test.ts
  - tests/unit/worker-shortcut-routing.test.ts
  - tests/unit/superagent-work-ui.test.ts
  - tests/unit/claude-worker-native.test.ts
  - tests/helpers/claude-conversation-fixture.ts
  - tests/e2e/desktop-superagent.spec.ts
  - vendor/janus-agent/superagent-orchestration.patch
  - src/renderer/src/components/janus/WorkflowDrafts.tsx
  - src/renderer/src/components/janus/SuperAgentBoard.tsx
  - tests/unit/conversation-topics-ui.test.ts
checks:
  answer:
    proof:
      basis: 4f049474c1a4609aa3813886fcc1a9b82c56f20a754a91259921773ea167f699
      method: "worker-shortcut-routing 验证 Codex、Claude 提问轮结束及满额排队后答复只接续一次。四卡联动实测等待提交时重复操作被禁用，隔离桌面使用本地 Codex 和模拟模型验证答复后继续执行。"
      result: pass
    expect: 编排中的 Worker 提问后，无论原生轮次仍在运行还是已经正常结束，用户回答一次即可接续原工作。正常换轮不会使父流程误报阻塞，用户无需再手动恢复。重复提交不重复派发。
  scope:
    proof:
      basis: 3d7c8a7546261352b1b0aa4589b954f82415ad9b134b4338a152cd3424158ae3
      method: "conversation-topics-ui 实测总览隐藏输入中的答复，返回后草稿保留，问题换版后失效。worker-shortcut-routing 核对暂停、停止、关闭和过期输入。隔离桌面验证前置任务均交付后才验收。"
      result: pass
    expect: 只有匹配当前工作与问题的答复才能接续。用户主动暂停、停止、关闭、真正失败、应用中断或送达不明时保留对应状态及处理规则。未交付完成前不提前启动依赖步骤。
  transfer:
    proof:
      basis: 29d472037accb99fb245d0a80293bd01cd3be70d1b0c9bde8205932948eb7d90
      method: "四卡场景实测答复默认私有，勾选验收只转交给指定下游，另一 Worker 单独收到补充。superagent-work-ui 验证失败重试保留原文、对象和事件身份，隔离桌面验证回答进入验收及返修。"
      result: pass
    expect: 需要下游遵循的用户要求和决定能追溯到原文，相关开发、验收及返修步骤即使在上游报告没有复述时也能取得。临时答复保持原工作归属，其他项目、无关分支和以后的新运行不会收到这些本次要求。
---
# 编排中的回答接续与要求交接

先解决两个已复现的问题。Worker 提问后正常结束当前轮次，用户回答可能已保存却没有送达，编排停在阻塞状态。上游完成报告没有复述用户补充时，下游可能漏掉实际需要遵守的要求。

用户通过回答界面直接回复 Worker。SuperAgent 负责移交，不代为判断。需要区分只给当前工作的回答和本次要交接的要求。适用于一次性编排和[常驻流程](orchestration.md)的每次运行。预设的[人工决策](decision-points.md)另有对应的等待条件。

## P0 实施约定

- 宿主把工作、问题、答复事件和接收步骤绑定到同一条输入回执。运行中的轮次追加输入。已结束的轮次须等完成通知与轮次状态一致，先登记接续，再收尾旧执行。确认退出后重新检查准入、依赖和代码检查点。主动暂停、停止、关闭及应用重启仍由原控制规则处理。
- 回答默认只给提问的工作。勾选「同步给验收」时只允许选择同一次运行的下游验收，相关返修沿用同一份原文。再次同步默认追加。明确替换须指向来自同一工作、接收方相同且仍有效的旧答复。保存旧记录供追溯，后续验收仅接受有效要求。
- 派发按来源引用原文，验收卡可展开「收到的要求」。长内容按资源版本续读，无法读取时阻止依赖工作启动并说明原因。原文不写入常驻模板，不增加执行权限。
- 常驻流程和人工决策沿用同一移交规则。切换画布时保留原问题的草稿、快捷选择和同步范围。满额时回答进入原工作队列，名额释放后只接续原问题。用户选定的方案在受影响的下游步骤可回看。
- 引擎来自项目锁定包。复现时按 `vendor/janus-agent/manifest.json` 的 `source.superagentHandoff` 和 `source.superagentOrchestration` 核对基线归档与补丁。后者以已包含 P0 的归档为基线。将对应基线归档解到 `janus-agent/`，在上一级目录应用相应补丁，再在包目录执行 `npm pack --ignore-scripts`。校验归档及安装文件哈希。
