<p align="center">
  <img src="./docs/assets/readme/janus-header.svg" alt="Janus 的双眼和切角面板，右侧是 JanusX 像素字标" width="300" />
</p>

<p align="center"><strong>中文</strong> · <a href="./README.md">English</a></p>

# JanusX

JanusX 是面向 AI 编程的桌面工作台。左栏按项目和 Git 工作树组织会话，中间运行 Codex、Claude Code 或 Shell，旁边可以打开文件、Git 差异或 React 组件的实时预览。

[Windows 下载](https://treex-xx.github.io/JanusX/) · [macOS 下载](https://github.com/TreeX-xx/JanusX/releases/tag/v0.9.10) · [所有版本](https://github.com/TreeX-xx/JanusX/releases)

<a href="./docs/assets/readme/zh-CN/workbench.png"><img src="./docs/assets/readme/zh-CN/workbench.png" alt="Fieldnotes 工作区中，左栏选中了修复分支的 Codex 会话，中间正在讨论零延时重试，右侧是发布清单组件的实时预览。" width="1000" /></a>

## 终端、对话和实时预览

- **并行开发。** 拖动标签拆分窗格，让一个终端跑测试，另一个继续开发。也可以在独立的 Git 工作树里处理另一项改动。
- **切换视图。** 在支持的 CLI 中，同一会话可以切换原生终端和对话视图，阅读回复、查看本轮改动并处理审批。
- **预览组件。** 从工具箱打开「设计」，选择工作树里的 JSX 或 TSX 文件。改动会在预览中实时刷新，也可以选中页面元素，将它引用到当前会话。

## 让 Janus 解释一处改动

在 Git 面板打开文件差异，点顶栏的 Janus，选择「解释改动」。示例里只把 `||` 换成了 `??`，却改变了零延时重试的行为。点击回答下方的行号，就能回到对应的代码。

<a href="./docs/assets/readme/zh-CN/git-review.gif"><img src="./docs/assets/readme/zh-CN/git-review.gif" alt="从 retry.js 的暂存差异向 Janus 提问，阅读零延时的解释，再点击行号高亮改动。" width="936" /></a>

也可以把 Janus 从顶栏放到桌面。受支持的会话需要回答或审批时，点击桌宠提醒就能回到对应请求。

## 用圆桌讨论一个决定

启用「Janus 圆桌」插件后，可以在 Janus 对话里发起议题。提案和质疑并排显示，主持人把待决定的问题交给你。左侧纪要随讨论更新，可以回看发言依据、采纳建议，并导出 Markdown。

<a href="./docs/assets/readme/zh-CN/roundtable.png"><img src="./docs/assets/readme/zh-CN/roundtable.png" alt="圆桌讨论是否允许零延时重试。左侧是纪要草稿，右侧并列展示提案与质疑，主持人在下方追问是否限制重试次数。" width="1000" /></a>

## 开始使用

支持 Windows 10 / 11 x64 和 macOS 15 及以上的 Apple Silicon Mac。安装后添加本地项目，选择分支并新建会话。Shell 可以直接使用。使用 Codex 或 Claude Code 前，请先安装并登录对应 CLI。Janus 的问答模型可在设置中单独配置。

[本地开发](./docs/development.md) · [贡献指南](./CONTRIBUTING.md) · [问题反馈](https://github.com/TreeX-xx/JanusX/issues) · [MIT 许可证](./LICENSE)

QQ 交流群 1125733779 · [入群二维码](https://raw.githubusercontent.com/TreeX-xx/JanusX/v0.9.3/wiki/assets/readme/qq-group-1.png) · [联系维护者](mailto:740288105@qq.com)
