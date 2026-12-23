---
id: agent-superagent-recovery
role: decision
state: confirmed
inputs:
  - src/main/janus/superagent/lifecycle-store.ts
  - src/main/janus/superagent/workers.ts
  - vendor/janus-agent/superagent-recovery.patch
  - vendor/janus-agent/superagent-archived-session.patch
  - tests/unit/codex-managed-recovery.test.ts
  - src/renderer/src/components/janus/WorkerRecovery.tsx
  - tests/unit/superagent-lifecycle.test.ts
---
# 实例回收与明确继续

工作、执行和进程实例分开记录。停止前核对进程身份，记录停止确认和空闲起点。重启时恢复工作与待处理项，原实例不存在时明确创建新的执行并交接已保存的上下文。

应用退出时，原生回合已完成且报告覆盖最后一次输入的工作保留结果。停止进程与保存结果一并确认。重启后调度器按同一工作、执行和投递核对结果，保留已就绪、已停止、执行失败和已结束等待处理的区别。停止已确认的历史实例不占用并发槽位，未确认的实例继续保留占用。重启不会重放输入或自动派工。

旧版退出时可能把已结束的回合写成中断。只有停止已确认、工作仍开放、最新执行与报告及派工版本吻合、没有未决投递，且同一原生会话最后的回合事件确认本轮已完成时，才修复该记录。证据缺失时保留中断。报告里的失败和未验证项原样保留，回合结束不代表验收通过。

继续原工作时，若受管 Codex 返回 -32600 且明确指出本次恢复的会话已归档，保留归档，核对原始输入、最近报告与工作目录后，只新建一次原生会话。沿用原工作身份、权限和待投递记录。归档前已完成的投递和已取消的输入不重发。身份不符、鉴权失败、超时和关键原文缺失时停止。

旧版归档失败卡在有明确待发输入且没有送达不明记录时提供“新会话继续”。当前实例可重新调度待发输入。重启后须由用户点击形成新的明确继续指令，加载卡片不会派工。
