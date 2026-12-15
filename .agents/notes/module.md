---
{
  "schema": "harness-note/2",
  "id": "b2e7f160-2d77-4cc4-8828-b9cf3e5d931a",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-10-03",
  "class": "architecture",
  "tags": [],
  "updated": "2026-12-12T05:27:54.851Z",
  "moduleState": "partial",
  "role": "project",
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/index.ts","role":"entry"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/preload/index.ts","role":"implementation"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/renderer/src/App.tsx","role":"implementation"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/ipc/register.ts","role":"implementation"}
  ]
}
---

# JanusX

## Responsibility

JanusX 是管理多个 AI 编程助手的桌面工作台。用户登记项目，选择运行环境和工作树，再启动 Shell、外部 CLI 或 Janus 对话。关闭视图、结束进程和恢复历史分别由不同服务处理。

## Design

### 一次开发会话如何运行

1. [桌面宿主](desktop/module.md)启动 Electron，装配窗口和 IPC。[工作台](workbench/module.md)管理项目导航、分屏、工具、对话与文件视图。
2. [工作区](workspace/module.md)确定目录、Local／WSL／SSH 环境和工作树。[终端](terminal/module.md)在目标侧启动进程并传送输入输出。[会话](sessions/module.md)维护稳定身份，读取原生转录并判断能否续接。
3. [Janus 对话与执行](agent/module.md)把模型、工具和审批接到共享引擎。普通对话、SuperAgent 派工和圆桌讨论有各自的权限与记录。

### 扩展与数据归属

[插件平台](plugins/module.md)管理安装、授权与扩展入口。业务模块持有自己的数据。[蓝图](blueprint/module.md)读取所选工作树里的原始 Note，[个人记忆与备忘录](knowledge/module.md)区分画像召回与用户直接编辑的记录。[远程访问](remote/module.md)让获准设备或飞书用户操作电脑上的会话。

跨模块构想归[产品规划](planning/module.md)。从模块进入专题可查设计取舍、需求和验收记录。维护文档时按[归属与迁移规则](blueprint/module-responsibilities.md)处理路径、身份和引用。

## Acceptance criteria

- [x] AC-1: 当前模块具有明确职责、项目归属与可核对的代码入口。
- [x] AC-2: 模块图不要求复制决策、Task、人工坐标或另存关系总表。
