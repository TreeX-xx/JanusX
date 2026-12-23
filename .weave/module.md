---
id: janusx
role: module
state: confirmed
inputs:
  - src/main/index.ts
  - src/preload/index.ts
---
# JanusX

JanusX 是管理多个 AI 编程助手的桌面工作台。这里按工程模块组织知识，需求、决策和实现入口可以从同一主题追溯。

**从蓝图开始**　[打开与排查](blueprint/install.md) · [蓝图 Plus](blueprint/module.md) · [脉络数据结构](blueprint/documents/topics.md) · [交付需求](blueprint/knowledge-to-delivery.md)

## 开发会话如何运行
<!-- weave: architecture id=structure -->

[桌面宿主](desktop/module.md)启动窗口和服务，[工作台](workbench/module.md)承载项目、会话与工具。用户在[工作区](workspace/module.md)选定运行环境和工作树后，可启动[终端](terminal/module.md)或 [Janus 对话](agent/module.md)。[会话服务](sessions/module.md)用独立身份保留历史和续接位置。

[插件平台](plugins/module.md)提供扩展与授权，[远程会话](remote/module.md)连接获准的设备。[个人记忆](knowledge/module.md)和[产品规划](planning/module.md)各自保存不同类型的信息。

## 如何维护

在 .weave/ 的所属模块内更新同一主题。原始资料放入 assets/，跨模块引用同一份原件。未定方案保留为想法，确认后再写验收条件。源码中的 `weave:主题ID` 对应文档头的 `id`，用脉络按 ID 读取。运行 `npm run check:weave` 通过仓库锁定的 MCP 核对索引与引用。

历史 Note 和旧任务可从迁移前的 Git 版本 `373a503e` 追溯。原蓝图兼容测试使用独立样例，项目根目录只维护 `.weave/`。
