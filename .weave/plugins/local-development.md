---
id: plugins-local-development
role: requirement
state: draft
progress:
  stage: done
  summary: 支持从本地导入插件、授权调试，并在切换项目时隔离资源与会话。
sources:
  - path: .weave/blueprint/documents/assets/requirements-373a503e.md
    at: 第三方插件导入与调试 · 旧版勾选 6/6
    sha256: 67e07e25c4014c1eb30cfe7b739adf663c84a4059da9641ad902bb9187339e34
inputs:
  - src/main/plugins/local-development.ts
  - src/main/plugins/distribution/import.ts
  - tests/unit/plugin-runtime.test.ts
checks:
  ac-1:
    expect: A scaffold-built folder travels import, authorize, enable, use, disable, uninstall with no restart.
  ac-2:
    expect: Six bad-package error codes demonstrate end to end。overprivileged bridge calls refuse with log entries。three crashes auto-disable.
  ac-3:
    expect: "The debug quartet works: linked-directory hot reload, bridge trace, log drawer, detached devtools."
  ac-4:
    expect: Verify plus the plugin gate stays green with new desktop cases。main holds no variable plugin import。the native page enforces CSP sandbox without same-origin or top-navigation and exposes no host preload API.
  ac-5:
    expect: 开发模式关闭时未签名目录不能执行，显式开启后只运行隔离页面。关闭、权限增加、重载和整应用重启均遵守来源与授权规则，复制安装不提升信任等级。
  ac-6:
    expect: 测试覆盖真实路径／符号链接越界、非法资源与网络／导航、伪造发送者、旧通道和项目切换迟到响应。拒绝有错误码和日志，用户数据及宿主会话不被清理误伤。
---
# 第三方插件导入与调试

开发者在本地模式下登记插件目录或导入包，查看清单、诊断和权限。页面在隔离环境中运行。停用后撤销运行能力，用户可以保留私有数据。
