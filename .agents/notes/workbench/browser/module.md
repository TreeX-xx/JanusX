---
{
  "schema": "harness-note/2",
  "id": "44aca046-ed94-41d7-87fc-631b74777cc8",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-12-12",
  "updated": "2026-12-12T05:29:28.721Z",
  "moduleState": "implemented",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/19cd1394-b2cb-4819-8fde-5f12de16574c",
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/browser/surface-manager.ts","role":"entry"},
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/browser/control-service.ts",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/browser/terminal-service.ts",
      "role": "implementation"
    },
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/computer/control.ts","role":"implementation"}
  ]
}
---

# 内置浏览器与桌面控制

## Responsibility

管理网页在工作台中的嵌入、独立浏览、元素选取，以及会话获准调用的浏览器和桌面操作。

## Design

[页面管理器](../../../../src/main/browser/surface-manager.ts)持有页面实例，工作台负责位置、尺寸与遮挡。[控制服务](../../../../src/main/browser/control-service.ts)将指令交给对应页面，终端接入通过[终端服务](../../../../src/main/browser/terminal-service.ts)建立。页面展示、会话控制和操作系统级[桌面控制](../../../../src/main/computer/control.ts)各有作用范围。

[浏览器表面](browser-surface.md)记录窗口和布局约束，[浏览器控制](browser-control.md)记录工具边界。选取元素后，用户可把页面上下文交给对话，具体编辑仍服从目标会话的工具权限。
