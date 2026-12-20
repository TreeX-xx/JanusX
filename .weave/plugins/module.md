---
id: plugins
role: module
state: confirmed
dependsOn:
  - workspace
inputs:
  - packages/plugin-sdk/src/manifest.ts
  - src/main/plugins/service.ts
  - src/renderer/src/extensions/plugin-icons.ts
  - src/renderer/src/extensions/manifest.ts
---
# 插件平台与市场

宿主负责发现、校验、安装和停用插件，按清单和用户授权开放工作区、视图、命令、模型及后台服务。

## 插件生命周期
<!-- weave: architecture id=structure -->

SDK 清单声明能力和入口，分发服务核验签名、版本和平台。安装后根据权限与项目范围启用，主进程在调用时重新核对上下文。原生后台另受插件身份与签名密钥限制。

## 插件图标
<!-- weave: decision id=icons -->

插件市场按插件 ID 选用宿主内置图标。工具箱和标签页默认沿用该图标。蓝图 Plus 和旧蓝图共用 `official.blueprint`，因此市场与 Plus 入口用图纸和圆规，旧蓝图视图保留三角尺，方便两个入口并列时区分。脉络 Weave 用线轴。两枚新图标沿用同组插件的圆角方底、奶油色主体和纯色块，深浅主题共用。
