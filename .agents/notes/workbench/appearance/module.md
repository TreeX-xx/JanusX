---
{
  "schema": "harness-note/2",
  "id": "bfd52f81-2c75-4d56-b1d1-79e193d2c6c4",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-12-12",
  "updated": "2026-12-12T05:29:28.721Z",
  "moduleState": "implemented",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/19cd1394-b2cb-4819-8fde-5f12de16574c",
  "codeRefs": [
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/components/AppSettingsModal.tsx",
      "role": "entry"
    },
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"packages/ui/src/index.tsx","role":"implementation"}
  ]
}
---

# 设置、主题与入门

## Responsibility

管理设置页导航、共享控件、主题、背景和首次使用引导。每个设置项的业务行为由对应服务负责。

## Design

[设置界面](../../../../src/renderer/src/components/AppSettingsModal.tsx)组织分类与按需加载。主窗口、独立编辑器与插件通过[主题定义](../../../../src/shared/theme/)和[共享 UI](../../../../packages/ui/src/index.tsx)保持外观一致。启动时的窗口底色与运行时主题切换分别处理。

[主题机制](theme-system.md)说明颜色和样式来源，[背景图](requirements/terminal-background-image.md)限定终端与对话的绘制行为。[设置布局](settings-layout.md)和[入门引导](first-run-learning.md)说明导航与再次学习入口。
