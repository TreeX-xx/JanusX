---
id: agent-superagent-environments
role: decision
state: confirmed
inputs:
  - src/main/janus/superagent/environments.ts
  - src/main/git/controlled-worktree.ts
  - src/main/janus/superagent/workspace-directory.ts
  - src/renderer/src/components/janus/topicScheduler.ts
  - src/renderer/src/components/janus/SuperAgentWorkspace.tsx
  - tests/unit/superagent-workspace-directory.test.ts
  - tests/unit/conversation-topics-ui.test.ts
  - src/main/janus/superagent/worker-access.ts
  - src/main/janus/superagent/desktop-chat-turn.ts
  - src/main/janus/superagent/desktop-service.ts
  - src/main/janus/superagent/store.ts
  - src/main/janus/superagent/worker-settings.ts
  - src/main/janus/superagent/claude-worker.ts
  - src/renderer/src/components/janus/SuperAgentWork.tsx
  - tests/unit/superagent-settings-tools.test.ts
  - tests/unit/superagent-worker-permissions.test.ts
---
# 受管工作环境与 Git 批准

每项工作绑定检出目录、分支和预期提交。创建隔离工作树、合并、推送和清理分别规划。批准绑定具体操作及当时的仓库状态，执行前复核。目录、目标或提交变化时重新确认。

## 只读分析

侧栏中已获准使用 SuperAgent 的项目都可作为分析目标。明确的项目、路径和已有话题归属优先。对没有指定项目的源码分析，路由可返回 analysis。宿主只核对消息中提到的模块名与各项目 plugins、packages、apps 和 src 下的直接子目录。多个获准项目中仅得到唯一匹配时才采用该推断。无匹配、重名模块或授权变化时先澄清。修改请求不使用这个推断来选择写入目录。

## 项目归属与能力

侧栏可以同时处理另一项工作。分类请求只提供获准项目、近期对话和本次问题。用户明确指代“当前项目”并由分类器返回 focused 时，才用发送时的侧栏项目。指定 Worker、流程或话题沿用其绑定。选中 Design、Figma、推演等能力不绑定侧栏。先确定目标，再按目标准备指令、读取项目资料和登记预览。需要项目的能力未得到单一目标时保留草稿，等待用户补充。预览按项目、对话和请求核对，打开时不切换侧栏。

## 只读派工

单项派工用 accessMode 标记只读分析。限制随工作保存，启动和恢复时按工作区及工作编号核对。复用现有检出目录，允许读取未提交的改动，不保存写入许可。Codex 使用只读文件系统配置，Claude 仅开放内置读取工具，均限制 Git 写入工具。后续实施需单独派工。已执行的工作不能原地转换权限。

工作卡区分待发送与送达不明。已有改动阻止启动时，未执行且输入待发送的单项工作可以由用户明确选择只读继续，沿用原工作，不自动重发。

## 验证范围

临时 Git 仓库验证了未提交修改下的只读派工、普通写入拦截和原工作继续。工作卡浏览器测试验证未发送提示与只读继续。模拟路由验证跨项目模块匹配、歧义澄清、当前项目指代与撤权。浏览器用模拟服务验证侧栏停留在 AICAM 时将 Design 请求和预览归到 JanusX，拒绝同请求编号的异项目预览，Figma 读取期间切换侧栏不改变投递项目。模拟引擎验证恢复时重新加载限制，Claude 检查启动参数。Windows Codex CLI 0.180.0 原生沙箱可读未提交内容，拒绝改写、新建及写入 .git。未验证在线模型对真实请求的分类和 Claude 原生执行。
