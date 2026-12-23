---
id: plugins-integrations-docker
role: decision
state: confirmed
inputs:
  - plugins/docker/src/main/managed-wsl.ts
  - src/main/plugins/container-terminals.ts
  - tests/e2e/desktop-smoke.spec.ts
---
# Docker 工具箱入口

可选官方插件在应用级面板调用本机 Docker CLI。容器终端和浏览器通过宿主提供的受控入口打开。操作前核对当前环境和容器身份。旧的独立管理面板试验不再作为安装前提。
