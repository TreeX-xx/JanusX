<p align="center">
  <img src="./docs/assets/readme/janus-header.svg" alt="Janus 的双眼和切角面板，右侧是 JanusX 像素字标" width="300" />
</p>

<p align="center"><strong>中文</strong> · <a href="./README.md">English</a></p>

# JanusX

JanusX 是面向 AI 编程的桌面工作台。左栏按项目和 Git 工作树组织会话。可以分屏同时运行 Codex、Claude Code 和 Shell，也可以在同一工作台打开文件、Git 差异和 React 组件的实时预览。

[Windows 下载](https://treex-xx.github.io/JanusX/) · [macOS 下载](https://treex-xx.github.io/JanusX/#mac-download) · [所有版本](https://github.com/TreeX-xx/JanusX/releases)

## SuperAgent 并行开发

在「设置 → 插件」中启用 SuperAgent，再从 Janus Island 打开。以 Fieldnotes 发布为例，四个 Worker 分别检查移动布局、修复零延时重试、验证离线同步和起草发布说明。看板会显示各自的分支和输出，点「补充」可以把新要求直接发给其中一个 Worker。

<a href="./docs/assets/readme/zh-CN/superagent.png"><img src="./docs/assets/readme/zh-CN/superagent.png" alt="SuperAgent 四格看板显示 Claude Code 和 Codex 的分支、重试代码差异、同步测试结果与发布说明草稿。" width="1000" /></a>

## 蓝图 Plus

启用「蓝图」和「脉络 Weave」插件，从工具箱打开「蓝图 Plus」。选中「断网后恢复同步」，画布会标出离线同步依赖的重试策略和本地存储。右侧可以展开验收条件，查看关联决策和实现文件。

<a href="./docs/assets/readme/zh-CN/blueprint.png"><img src="./docs/assets/readme/zh-CN/blueprint.png" alt="蓝图 Plus 展示 Fieldnotes 的六个模块，选中的离线同步模块连接重试策略和本地存储，右侧展开了验收条件。" width="1000" /></a>

## 终端和对话

<a href="./docs/assets/readme/zh-CN/workbench-hero.png"><img src="./docs/assets/readme/zh-CN/workbench-hero.png" alt="Fieldnotes 工作区左侧运行 Claude Code 原生终端，右侧打开 Codex 对话。" width="1000" /></a>

- **并行开发。** 把会话拖到窗格边缘，即可分屏操作。不同分支的改动可以放在独立的 Git 工作树里处理。
- **切换视图。** 在支持的 CLI 中，同一会话可以切换原生终端和对话视图，阅读回复、查看本轮改动并处理审批。
- **在回复中看图。** 让助手用 `mermaid`、`chart` 或 `html` 标记 Markdown 代码块。流程图可缩放，HTML 支持本地样式和原生折叠，禁用脚本和外部请求。点「源码」可查看和复制原文。

例如，输入「请用 chart 代码块展示以下 JSON」并附上 `{"type":"bar","labels":["周一","周二"],"data":[12,18]}`。将 `bar` 换成 `line` 或 `pie` 可显示折线图或饼图。悬停或聚焦图表后用方向键可以查看数值。

## 右侧工作台

### 文件树

在当前工作树里搜索文件，双击后就在会话旁边打开。

<a href="./docs/assets/readme/zh-CN/file-tree.gif"><img src="./docs/assets/readme/zh-CN/file-tree.gif" alt="在文件树搜索 release.md，并在工作区打开发布清单。" width="1000" /></a>

### Git

在同一面板查看文件差异、暂存改动，也可以切到历史查看每个提交改了哪些文件。

<a href="./docs/assets/readme/zh-CN/git.gif"><img src="./docs/assets/readme/zh-CN/git.gif" alt="打开 retry.ts 的 Git 差异，暂存改动，再切到历史查看提交详情。" width="1000" /></a>

### 自动化

从工具箱打开「自动化」，用卡片组织提醒与代码审查任务，为每项任务设置运行周期。也可以立即运行并查看结果。定时任务在 JanusX 运行期间执行。

<a href="./docs/assets/readme/zh-CN/automations.gif"><img src="./docs/assets/readme/zh-CN/automations.gif" alt="调整发布提醒的运行间隔，手动运行一次，并查看结果。" width="1000" /></a>

### 设计

启用「设计」插件后，从工具箱打开「设计」并选择 JSX 或 TSX 文件。代码改动会反映在 React 实时预览中，也可以选中元素并引用到当前会话。

<a href="./docs/assets/readme/zh-CN/design-iphone-workbench.png"><img src="./docs/assets/readme/zh-CN/design-iphone-workbench.png" alt="Codex 会话右侧的「设计」工具实时预览 JanusX iPhone 工作台原型，手机会话列表显示 Codex、Claude Code 和 Shell。" width="1000" /></a>

## 开始使用

支持 Windows 10 / 11 x64 和 macOS 15 及以上的 Apple Silicon Mac。安装后添加本地项目，选择分支并新建会话。Shell 可以直接使用。使用 Codex 或 Claude Code 前，请先安装并登录对应 CLI。Janus 的问答模型可在设置中单独配置。

[本地开发](./docs/development.md) · [贡献指南](./CONTRIBUTING.md) · [问题反馈](https://github.com/TreeX-xx/JanusX/issues) · [MIT 许可证](./LICENSE)

「JanusX 官方发布」表示该插件由 JanusX 发布。详见[第三方商标声明](./TRADEMARKS.md)和[软件声明](./NOTICE)。

QQ 交流群 1125733779 · [入群二维码](https://raw.githubusercontent.com/TreeX-xx/JanusX/v0.9.3/wiki/assets/readme/qq-group-1.png) · [联系维护者](mailto:740288105@qq.com)
