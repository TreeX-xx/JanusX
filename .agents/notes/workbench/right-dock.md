---
{
  "schema": "harness-note/2",
  "id": "a73f2f05-7198-52b1-90ca-187f682460c1",
  "kind": "decision",
  "lifecycle": "implemented",
  "created": "2026-07-19",
  "class": "architecture",
  "extensions": {
    "r6Organization": {
      "sourcePath": ".agents/notes/2026-07-19-agent-note-right-dock-rail-with-semantic-file-icons--a73f2f05.md",
      "sourceHash": "1f9832e09ef28f7203c6aef35005d94ee0be06cb94fa41123eff164448cb0a67",
      "originalBodyHash": "364955ecc709a743e53d569237272defdfbcff2ad862813402e823f358ac15e1",
      "category": "formal",
      "reason": "Retains the source decision in implemented lifecycle; body documents Right dock rail with semantic file icons. No age-based archival.",
      "edits": ["Removed redundant Agent Note title prefix","Removed lifecycle duplicated by frontmatter"],
      "baseline": {
        "revision": "d59d9a8808cf2e3a2f02520144d8371a20ebdf56",
        "path": ".agents/notes/implemented/architecture/2026-07-19-right-dock.md",
        "sourceHash": "1f9832e09ef28f7203c6aef35005d94ee0be06cb94fa41123eff164448cb0a67",
        "originalBodyHash": "364955ecc709a743e53d569237272defdfbcff2ad862813402e823f358ac15e1"
      }
    }
  },
  "updated": "2026-12-12T05:53:44.216Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/19cd1394-b2cb-4819-8fde-5f12de16574c"
}
---

# 右侧工具栏、浮层与文件图标

## Problem

文件树、Git 和项目相关工具需要在同一工作区快速切换，并为新插件留出入口。工具的选择、可见性、浮动位置和固定宽度需要有统一归属。文件类型、选中状态和 Git 状态需要分别可辨。

## Decision

### 入口与状态

[工具注册表](../../../src/renderer/src/right-tools/registry.ts)提供可用视图。[内置定义](../../../src/renderer/src/extensions/builtins.tsx)注册文件和 Git。[插件运行时](../../../src/renderer/src/extensions/plugin-runtime.tsx)确认市场包已启用并声明 views.hostTools.v1 后，再装配宿主提供的[仓库面板](../plugins/repository/module.md)。仓库默认跟随项目，也可固定到某个仓库。自动化使用[工具箱的全局标签](global-tool-layout.md#decision)。会话历史从主区导航进入。

标题栏按钮打开上次可用的工具，首次优先打开文件。悬停或键盘聚焦可以预加载，点击才选择。[工具宿主](../../../src/renderer/src/components/right-tools/RightToolHost.tsx)统一处理挂载、重试和关闭。隐藏视图停止活动订阅，已发出的请求需要核对所属工作区和请求版本。关闭视图不会结束终端或清除服务数据。

### 浮动与固定

[右侧工具区](../../../src/renderer/src/components/right-tools/RightDock.tsx)浮动时覆盖工作区，拖动标题区可以移动，边缘和角落可以调节大小。点击外部或按 Escape 收起，工具自身的菜单继续接收交互。固定后为工具保留一列，使用[共享宽度](../../../src/renderer/src/right-tools/state.ts) 360 到 620 像素。窗口过窄时暂时改为浮动，空间恢复后采用保存的宽度。显式关闭后下次以浮动方式打开。

### 切换与文件状态

切换工具时内容直接采用目标宽度，外层再完成过渡。同一窗口中的切换保留浮层位置与高度。快速切换合并中间激活，避免重复触发视图初始化。切换项目后只在可见区域等待新目标的数据，见[目录读取与定位](files/file-tree-reveal-race.md)。

文件图标表达文件类型，选中行使用主题提供的中性底色，版本控制状态单独展示。提示框出现时才订阅必要的尺寸和滚动事件，异步内容改变大小后重新定位。

## Alternatives considered

每个工具使用独立窗口会分散项目上下文。固定标签条会随工具数量增加而挤压内容。共享容器让各工具统一使用键盘、尺寸和焦点规则，同时允许不同扩展维护各自的业务状态。

## Consequences

同一工具区一次展示一个工具。视图和后端服务的生命周期分开，隐藏视图仍要避免抢焦点和重复请求。回归入口为[布局](../../../tests/unit/right-tool-dock.test.ts)与[状态持久化](../../../tests/unit/right-tool-state.test.ts)。

原始记录可在 Git `fed506c40eb46dbf8d7180ceb7c336448481341e:.agents/notes/workbench/right-dock.md` 逐项复核。
