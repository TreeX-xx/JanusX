---
id: plugins
role: module
state: confirmed
dependsOn:
  - workspace
inputs:
  - packages/plugin-sdk/src/manifest.ts
  - src/main/plugins/service.ts
---
# 插件平台与市场

宿主负责发现、校验、安装和停用插件，按清单和用户授权开放工作区、视图、命令、模型及后台服务。

## 插件生命周期
<!-- weave: architecture id=structure -->

SDK 清单声明能力和入口，分发服务核验签名、版本和平台。安装后根据权限与项目范围启用，主进程在调用时重新核对上下文。原生后台另受插件身份与签名密钥限制。
