---
id: agent-superagent-runtime-boundaries
role: idea
state: draft
---
# 分派故障与共享运行时边界

复查拒派、环境阻塞或中断恢复时，分别核对输入是否落盘、目标是否唯一、Worker 是否真正启动。可复用调度逻辑适合下沉，桌面授权、目录选择和展示由宿主保留。跨宿主行为稳定后再决定拆分范围。
