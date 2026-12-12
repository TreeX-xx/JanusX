---
{
  "schema": "harness-note/2",
  "id": "19cd1394-b2cb-4819-8fde-5f12de16574c",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-09-26",
  "class": "architecture",
  "tags": ["product","surface"],
  "relations": [],
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/b2e7f160-2d77-4cc4-8828-b9cf3e5d931a",
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/renderer/src/App.tsx","role":"entry"},
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/components/TerminalArea.tsx",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/components/right-tools/RightDock.tsx",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/lib/workspace-pane.ts",
      "role": "implementation"
    }
  ],
  "updated": "2026-12-12T05:27:54.851Z",
  "moduleState": "partial"
}
---

# 工作台与交互

## Responsibility

工作台在一个桌面窗口中组织项目导航、分屏、会话和全局工具。项目选择、终端实例、工具标签及文件草稿各自维护状态。

## Design

[应用入口](../../../src/renderer/src/App.tsx)组合侧栏、主区和工具区。新建会话、最近会话、历史和设置共用导航。项目终端可以跨工作区分屏，[全局工具](global-tool-layout.md)有独立的标签与焦点。右侧工具可浮出或固定，规则见[工具栏](right-dock.md)。

[会话交互](conversation/module.md)管理输入、问题和消息流。[Island](island/module.md)提供快捷提问、角色与通知。[文件工具](files/module.md)管理编辑、差异和预览。[浏览器](browser/module.md)持有独立页面。[外观与入门](appearance/module.md)维护主题、设置和引导。

工具箱通过[扩展入口](../../../src/renderer/src/extensions/)接入插件。运行配置由[项目服务](../workspace/projects/module.md)执行。轻量模式按需加载面板、回收缓存并减少屏外渲染，取舍和实测见[长会话性能](long-session-performance.md#轻量模式)。

## Acceptance criteria

以下为 2026-09-26 整理的历史验收，原编号、条文与勾选状态保留给已有 Task。篇数与迁移样例记录不代表当前范围。

- [x] AC-1: 本域 31 篇直接子全部携带有效 parent。
- [ ] AC-2: own-namespace 生命周期对保留两篇，不判重复删除。
- [ ] AC-3: 历史迁移样例已清理（2026-09-27 随鹈鹕骑行 Note 一并移除），不再保留隔离样例。
