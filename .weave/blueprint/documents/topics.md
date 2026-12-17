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

## 验收证据
<!-- weave: decision id=evidence -->

checks 保存可单独验证的条件。通用约束写入 rules，工作顺序写入 needs，实现与测试写入 inputs。读取条件后实际执行检查，再用 MCP 记录结果。实现变化会使先前证据需要复核。
