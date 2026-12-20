---
id: plugins-sdk
state: confirmed
inputs:
  - src/main/plugins/service.ts
  - packages/plugin-sdk/template/manifest.json
  - tests/unit/plugin-sdk.test.ts
  - src/renderer/src/extensions/plugin-bounds.ts
  - src/renderer/src/extensions/plugin-runtime.tsx
  - src/main/plugins/runtime.ts
  - src/preload/plugin.ts
---
# 插件 SDK、授权与宿主边界

插件以清单声明版本、入口、权限和能力。宿主校验签名、内容摘要与兼容性。原生后台额外要求插件标识和签名密钥同时获准。本地开发来源和已签名包分开展示。

## 页面、命令与数据
<!-- weave: architecture id=host -->

页面经 MessagePort 使用公开 SDK，主进程核对实例、项目、作用域和参数。入口、命令和视图分别注册。文档写入需原文版本与明确编辑能力，网络和凭据经过宿主代理，私有数据按插件和作用域隔离。

工作区内嵌的原生插件视图独立于宿主页面。只有同时贴住工作区左边和底边的窗格，才沿用宿主当前的左下圆角。侧栏收起、进入窄栏或底部安装栏占位时恢复直角。宿主按 CSS 像素传递半径，预加载脚本负责裁切。蓝图和蓝图 Plus 在 `data-jx-workspace-corner` 生效时把页面底色移到内容层，让侧栏材质透过切口。签名插件测试检查角落的透明度，完整工作台测试覆盖侧栏收起和展开。

Janus 提醒、通知中心和 Island 展开时，原生插件视图会挡住宿主浮层。宿主先在原位置绘制当前插件的最后一帧，再移开原生视图。静帧只保留在内存中，不接收输入。浮层收起后原实例接回，切换项目或工作树时清除旧帧。宿主只取当前插件自己的画面，跳过独立窗口和带内嵌浏览器的视图。相同位置和尺寸无需重复设置，避免宿主动效干扰插件内的鼠标指针。

## 更新与回退
<!-- weave: decision id=upgrade -->

先完成新包下载和校验。权限指纹不变且能力无新增时可以沿用启用状态，否则重新审阅。旧实例失效后不能沿用授权。停用和卸载都不等同于删除私有数据。

## 四种视图的清单示例

脚手架用同一份清单声明工作区、右栏、工作台和 Island 入口。修改示例时，与 `packages/plugin-sdk/template/manifest.json` 一起通过 SDK 的解析与一致性测试。

```json
{
  "schemaVersion": 1,
  "id": "example.project-reference",
  "name": "Project reference",
  "version": "0.1.0",
  "engines": { "pluginApi": "^1.0.0" },
  "capabilities": { "required": ["views.workspace", "views.right", "views.workbench", "views.island", "island.status", "commands.openView", "storage.watch"], "optional": [] },
  "permissions": [
    { "name": "workspace.context.read" },
    { "name": "workspace.files.read", "paths": ["README.md", "package.json"] },
    { "name": "plugin.storage" },
    { "name": "ui.views.open" },
    { "name": "ui.toast" },
    { "name": "ui.island" }
  ],
  "contributes": {
    "views": [
      { "id": "details", "title": "Reference", "entry": "dist/index.html", "location": "workspace", "scope": "project", "instancePolicy": "single", "icon": "book", "order": 100 },
      { "id": "summary", "title": "Summary", "entry": "dist/summary.html", "location": "right", "scope": "project", "instancePolicy": "single", "icon": "list", "order": 100 },
      { "id": "desk", "title": "Reference desk", "entry": "dist/index.html", "location": "workbench", "scope": "project", "instancePolicy": "single", "icon": "book", "order": 100 },
      { "id": "island", "title": "Reference tool", "entry": "dist/summary.html", "location": "island", "scope": "project", "instancePolicy": "single", "icon": "list", "order": 100 }
    ],
    "commands": [
      { "id": "open-details", "title": "Open project reference", "action": { "type": "openView", "view": "details" } },
      { "id": "open-summary", "title": "Open reference summary", "action": { "type": "openView", "view": "summary" } },
      { "id": "open-desk", "title": "Open reference desk", "action": { "type": "openView", "view": "desk" } },
      { "id": "open-island", "title": "Open reference tool", "action": { "type": "openView", "view": "island" } }
    ],
    "island": [{ "id": "reference", "title": "Project reference", "scope": "project", "actions": ["open-desk", "open-island", "open-summary"] }],
    "menus": [
      { "location": "toolbox", "command": "open-details", "when": "projectOpen", "order": 100 },
      { "location": "workspace-add", "command": "open-details", "when": "projectOpen", "order": 100 }
    ],
    "keybindings": [
      { "command": "open-details", "key": "Ctrl+Alt+Shift+R", "mac": "Meta+Alt+Shift+R", "when": "projectOpen" }
    ]
  }
}
```
