---
id: plugins-integrations
role: module
state: confirmed
inputs:
  - plugins/figma/manifest.json
  - src/main/terminal/codex-figma.ts
---
# 外部服务与开发工具

维护可选开发工具如何接入本机环境和外部服务。

## 调用边界
<!-- weave: architecture id=structure -->

Docker 使用选中的容器环境。CPA 区分本地托管和外部实例。Apple 构建工具读取工作树中的 Xcode 工程。飞书文档在预览确认后发布，私聊控制走[远程网关](../../remote/module.md)。各插件分别校验登录和运行依赖。

## Windows 远程操作

[Remote](remote.md) 通过已有 SSH 连接 Windows 和用户选定的 WSL 环境。工具箱标签和托管的 Codex 会话共享容器查询、配置预览和操作记录。Windows 桌面或选定目录需要单独共享给 Codex，文件传输复用 SFTP。每次变更都由用户在标签页单独批准。
