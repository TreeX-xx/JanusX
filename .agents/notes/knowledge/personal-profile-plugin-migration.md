---
{
  "schema": "harness-note/2",
  "id": "b1189275-468a-454c-b4c3-099075d96b7e",
  "kind": "note",
  "lifecycle": "accepted",
  "created": "2026-11-30",
  "updated": "2026-11-30T17:41:26Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/c1c04881-a2fb-430f-bc26-528027d0e5cf",
  "tags": ["persona", "personal-memory", "plugins"],
  "relations": [
    {"type": "related-to", "target": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/a9db8978-8241-408f-afa2-50f28a5f8c60"}
  ]
}
---

# 个人画像官方插件的拆分与交付

2026-11-30 完成 `official.personal-profile` 0.1.0 的开发与本地发行演练。设置的「插件 → 发现插件」顶部可展示个人画像，进入详情后可下载、审阅权限、启用和打开。顶部卡片只随本机可见的已验证目录条目出现。当前公开上架待正式签名和发布。[产品决策](personal-profile-plugin.md) · [发布元数据](../../../plugins/personal-profile/release.json)

## 实施顺序和归属

| 步骤 | 已落地的边界 |
| --- | --- |
| 1. 隔离启动 | 桌面移除开窗前的旧库清理，以及 IPC 注册时的队列恢复、精炼和维护定时器。旧知识 IPC 转发到当前已授权的插件。会话转录仍共用宿主的系统通知识别函数，备忘录和 Agent 权限审计继续由宿主维护。[启动注册](../../../src/main/ipc/register.ts) · [兼容入口](../../../src/main/ipc/knowledge-handlers.ts) |
| 2. 拆出服务 | 插件独立构建为原生服务和三个应用级视图。服务负责采集、候选、审核、召回、遗忘和定时维护。已有算法与组件由插件构建复用。宿主向获准的官方服务提供用户原有设置、模型代理和必要事件，权限沿用插件授权与启停周期。[服务](../../../plugins/personal-profile/src/service.ts) · [宿主接口](../../../src/main/personal-profile/port.ts) · [插件清单](../../../plugins/personal-profile/manifest.json) |
| 3. 移交数据 | 首次启用后只读导入当前配置的旧库。临时目录写完数据及版本标记后原子改名，后续写入只到插件专属目录。无法完成或不支持的数据版本会阻止启用。[导入实现](../../../plugins/personal-profile/src/migration.ts) |
| 4. 接通调用方 | 工作台、右栏和设置页从插件声明取得，关闭面板后仍按用户偏好召回。灵动岛只接收待审核记忆的数量。三个显式记忆工具随启用注册、随停用撤回，保存和遗忘保留操作审批。项目域聊天使用独立上下文，终端习惯采集还需要用户打开子开关。[视图](../../../plugins/personal-profile/src/view.tsx) · [聊天](../../../src/main/llm/chat-orchestrator.ts) · [工具](../../../src/main/agent/runtime/tools/user-memory-tools.ts) |
| 5. 接入顶部精选 | 封面、图标、中英文文案、详情和授权说明已接入发现页。停用后服务退出，崩溃后宿主撤回能力。安装、更新、回退和卸载沿用官方签名插件流程。[精选卡](../../../src/renderer/src/components/plugins/PluginCatalogFeature.tsx) · [桌面安装验收](../../../scripts/plugins/check-personal-profile-desktop.mjs) |

## 已有用户的数据

旧实验开关仅在设置页提示迁移，用户自行决定安装和启用。首次读取当前用户目录下的 `janusx/knowledge`，支持显式配置的 `JANUSX_KNOWLEDGE_ROOT`。开发版或便携版仅在符合旧路径条件时询问是否导入标准版资料。个人采集、工程习惯、聊天使用和保留期沿用当前用户的子设置。[来源选择](../../../src/main/personal-profile/legacy-source.ts) · [子设置](../../../src/main/personal-profile/settings.ts)

导入手动资料、个人事实和候选、被引用的来源与附件、近期事件、审核和撤回记录，以及可继续执行的队列状态。共享观察按个人归属、来源引用和已开启的习惯采集范围筛选，附件校验内容摘要。导入中断可重试，旧库保留。正常卸载保留插件数据，显式清除后重装从空库开始。插件私有库在当前用户的 `janusx/plugins/data/official.personal-profile/native/memory` 下。[迁移和重装回归](../../../tests/unit/personal-profile-plugin.test.ts)

## 启动实测

同一台 macOS 27.0 arm64，空工作区、面板关闭，旧库含 128 条合成观察。旧宿主关闭画像，新宿主分别设为未安装、已安装停用和已启用。每种状态预热后重新启动 Electron 三次，轮换启动顺序。表中是中位数。首屏按 `#root` 下首个可见元素计时。进程树 RSS 从 Electron 接通后每 250 ms 取样，启动后第 10 秒记录空闲值。读取次数仅统计主进程对旧库的 `readFile` 和 `readdir`。[12 次原始采样](../../../docs/assets/plugins/personal-profile/startup-samples.json)

| 状态 | 首屏 ms | 采样峰值 MiB | 第 10 秒 MiB | 旧库文件读取 / 目录读取 | 画像服务进程 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 旧版关闭画像 | 1869 | 657 | 657 | 51 / 5 | 0 |
| 新版未安装 | 1398 | 726 | 726 | 0 / 0 | 0 |
| 已安装停用 | 1453 | 724 | 724 | 0 / 0 | 0 |
| 已启用、面板关闭 | 1519 | 806 | 806 | 0 / 0 | 1 |

未安装和停用时画像进程数和旧库读取次数均为零。整树 RSS 会重复计入共享页。旧版第 10 秒为 391–731 MiB，新版未安装为 715–732 MiB。这组样本无法证明整机内存稳定下降。独立服务在启用后有可见的驻留成本。

## 发行和验证记录

- 开发宿主 0.9.10，插件 0.1.0。正式兼容范围设为 `>=0.9.11 <1.0.0`，发布元数据列出 macOS arm64 和 Windows x64。标准本地打包流程生成并验签了 467,942 字节的独立包。macOS 桌面使用隔离的 HTTPS 目录、临时签名和同构建宿主验证。Windows 桌面与公开目录尚待发布验证。[签名流程](../../../.github/workflows/release-plugins.yml)
- 真实 Electron 从顶部精选进入详情、下载、审阅权限、启用，并在无项目时打开带已导入资料的工作台。另验证停用、重启、服务异常退出、更新、回滚、重装、显式清除、损坏包和目录撤下。运行 `npm run test:personal-profile:desktop` 可重现。[顶部精选截图](../../../docs/assets/plugins/personal-profile/featured.jpg) · [详情截图](../../../docs/assets/plugins/personal-profile/details.jpg) · [工作台截图](../../../docs/assets/plugins/personal-profile/workbench.jpg)
- `npm run plugins:personal-profile:check` 构建独立包并运行真实子进程回归，覆盖首次导入中断、重复事件、审核、召回、关闭召回、遗忘和恢复。依赖检查覆盖主进程、preload、renderer 和工作区后端。画像引擎与业务 UI 只进入插件包。[运行回归](../../../tests/unit/personal-profile-plugin.test.ts) · [构建边界](../../../tests/unit/blueprint-host-boundary.test.ts)
- 64 组画像、聊天、工具和插件平台回归共 779 项通过。macOS 运行插件文件边界用例时，临时目录取系统临时目录的真实路径。蓝图的 renderer 依赖基线在拆分前后都因已有的 `workspace-blueprint.ts` 失败，个人画像的四个入口边界检查通过。
- 后续单独推进架构和交互重构，包括只采集用户输入、扩展终端覆盖、改进审核与纠正。首版延续既有采集策略，无工作区的个人聊天可按原设置保存助手回复。[后续方向](personal-memory-workspace.md)
