---
id: agent-superagent-recovery
role: decision
state: confirmed
inputs:
  - src/main/janus/superagent/lifecycle-store.ts
  - src/main/janus/superagent/workers.ts
---
# 实例回收与明确继续

工作、执行和进程实例分开记录。停止前核对进程身份，记录停止确认和空闲起点。重启时恢复工作与待处理项，原实例不存在时明确创建新的执行并交接已保存的上下文。
