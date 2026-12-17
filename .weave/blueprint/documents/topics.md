---
id: blueprint-documents-topics
state: confirmed
inputs:
  - docs/examples/weave/topic.schema.json
---
# 脉络的主题、章节与资料

每个模块由 module.md 声明。知识按最近的模块归属，原件放在该模块的 assets/。引用记录相对路径、SHA-256 和可选位置。原件变化另存新版，多个主题可以共用同一份原件。

## 章节与独立主题
<!-- weave: decision id=split -->

同一篇需求可含架构或决策章节。用稳定的章节键定位，只在需要独立复用、确认、撤回或验收时拆成主题。想法保留复查条件，明确采纳后保留身份并转成需求。

## 工程进度

需求确认状态由 state 表示。无进度记录时，草稿显示待规划，已确认的需求显示已确认。实际动工后，progress.stage 可为 active（实施中）、done（已完成）、paused（暂缓）或 cancelled（已取消）。progress.summary 用一句话交代已交付和剩余范围。暂缓或取消须有明确决定。

看板按进度分组。历史勾选可作为迁移资料追溯，当前验收结果仅在详情和追溯中展示。验证失败或实现改变不会自行改写交付阶段。

## 验收证据
<!-- weave: decision id=evidence -->

checks 保存可单独验证的条件。通用约束写入 rules，工作顺序写入 needs，实现与测试写入 inputs。读取条件后实际执行检查，再用 MCP 记录结果。实现变化会使先前证据需要复核。
