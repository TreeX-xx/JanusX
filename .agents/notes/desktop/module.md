---
{
  "schema": "harness-note/2",
  "id": "3a4dc304-70dd-49e4-b46a-ee2fc0fbc83e",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-09-26",
  "class": "architecture",
  "tags": ["desktop","distribution"],
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/b2e7f160-2d77-4cc4-8828-b9cf3e5d931a",
  "relations": [],
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/index.ts","role":"entry"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/ipc/register.ts","role":"implementation"}
  ],
  "updated": "2026-12-12T05:27:54.851Z",
  "moduleState": "partial"
}
---

# 桌面宿主与发布

## Responsibility

负责应用启动、用户数据目录、窗口、跨进程通信、平台差异与退出清理。领域服务通过主进程注册，渲染端通过受限桥接调用。

## Design

[主进程入口](../../../src/main/index.ts)准备应用配置和启动诊断，[服务装配](../../../src/main/bootstrap/services.ts)创建运行时依赖。[IPC 注册](../../../src/main/ipc/register.ts)区分进程级处理器和窗口级监听，主窗口重建时更新窗口引用。[预加载脚本](../../../src/preload/index.ts)向沙箱页面暴露桌面接口。

[数据目录](application-profile.md)区分开发和安装环境。窗口加载器限制替换工作台的顶层导航，网页内容由[浏览器](../workbench/browser/module.md)独立承载。关闭窗口和[退出应用](application-shutdown.md)分别释放视图与进程资源。平台适配见[运行时边界](platform-runtime-boundaries.md)。

[构建与发布](release/module.md)管理验证、运行依赖和应用更新。[插件市场](../plugins/module.md)单独验证插件包。产品展示素材的更新方法见 [README 演示](readme-showcase.md)。

## Acceptance criteria

以下保留 2026-09-26 文档整理的验收原文与勾选状态，供旧 Task 引用；其中篇数是当时快照，不是当前模块大小，新增工作也不强制改写历史 parent。

- [x] AC-1: 本域 21 篇直接子全部携带有效 parent。
- [ ] AC-2: 两篇正名文件后缀与 id 一致，无 flat-layout 违规残留。
- [ ] AC-3: github-maintenance 归属产品面，本域不重复收纳。
