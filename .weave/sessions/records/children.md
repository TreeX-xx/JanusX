---
id: sessions-records-children
state: confirmed
---
# 如何识别子会话

只有原生记录能把任务和发起它的会话、回合关联起来时，才在当前终端显示。不能根据目录、标题、时间或普通消息中的 ID 推断归属。

- Codex 核对子线程来源和根线程派发事件。
- Claude Code 核对 Agent 或 Task 工具调用和原生 agent ID。恢复历史时还要匹配对应的工具结果与子代理记录。
- OpenCode 同时核对派发工具元数据、父会话、项目和分叉标记。
- DSH 核对当前会话自己的子任务目录、子会话头与描述记录，排除继承的历史。
- Antigravity 核对父会话、首条原生委派记录中的收发双方和发起工具调用。不能解析时不建立关联。

识别出子会话后，再判断是否允许发送。各引擎的交互边界见[单会话并行进度与子智能体对话](../../workbench/conversation/agent-monitor.md)。
