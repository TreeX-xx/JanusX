---
id: agent-superagent-recovery
role: decision
state: confirmed
inputs:
  - src/main/janus/superagent/codex-history-health.ts
  - src/shared/superagent-worker.ts
  - src/main/janus/superagent/desktop-service.ts
  - src/renderer/src/components/janus/SuperAgentWork.tsx
  - tests/unit/superagent-codex-history-health.test.ts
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

## Codex 历史库损坏

原生恢复线程明确报告 thread_history 数据库损坏时，工作卡提示先备份修复。再次启动或继续前，桌面核对工作区、工作与最新失败执行，只读检查本机 Codex 目录下对应历史库的表结构。若仍报告损坏，阻止本次重复派工。缺库、锁定和其他异常交由原生 CLI 处理。应用不会自动删除历史、改换线程或重放任务。

2026-12-28 在 Windows 隔离副本中复现 SQLite 错误 11。备份并移开损坏的历史库后，本机 Codex 0.180.0 从原始会话文件恢复了该线程，重建库通过完整性检查。此验证仅覆盖本次实例，不能保证其他损坏库或缺失原始记录的会话可恢复。
