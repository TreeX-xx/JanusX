# JanusX Remote · 第二版界面设计

[打开离线预览](index.html)　·　[浅色 Docker](index.html#light-3)　·　[深色 Docker](index.html#dark-3)

默认打开浅色 Docker 页。按 `D` 在同一页切换明暗，用数字键 `1` 至 `6` 或左右方向键翻页。底栏也提供选页、主题与缩放按钮。按 `Esc` 恢复自适应预览。

可从「添加服务器」开始，切到 WSL 环境并查看 nginx 日志，再打开配置差异，选择「拒绝」或「仅批准本次」。界面使用模拟数据，连接框仅作展示。预览不采集凭据，不访问网络，不会执行命令或更改配置。

## 视觉取舍

让右侧 Remote 继承 JanusX 工作区的排版和控件风格。中间对话给出结论，右侧保留可核对的状态、日志和配置差异。

| 元素 | 纸白浅色 | 石墨深色 |
| --- | --- | --- |
| 工作区 / 导航栏 | `#FFFFFF` / `#F7F7F6` | `#191919` / `#121212` |
| 主按钮 / 选中行 | `#1B1B1A` / `#EAEAE9` | `#EFEFEE` / `#303030` |
| 趋势线 / 分隔线 | `#606160` / `#E6E6E4` | `#ADADAC` / `#333333` |
| 运行 / 警告 | `#34805E` / `#94610D` | `#7FB094` / `#DBB46D` |

容器行的灰底表示选中，圆点和文字表示状态。CPU 与内存使用单色细线。配置增删行同时保留正负号和低饱和度底色，方便快速核对将要修改的内容。

## 高清界面图

每张图均为 2880 × 1800 像素。预览底栏只用于评审，导出的工作区图片不包含底栏。

| 界面 | 浅色 | 深色 |
| --- | --- | --- |
| 添加 SSH 服务器 | [查看](light/01-connect.png) | [查看](dark/01-connect.png) |
| 连接概览与环境切换 | [查看](light/02-overview.png) | [查看](dark/02-overview.png) |
| Docker 容器 | [查看](light/03-docker.png) | [查看](dark/03-docker.png) |
| 终端与 nginx 日志 | [查看](light/04-terminal.png) | [查看](dark/04-terminal.png) |
| 配置差异与单次审批 | [查看](light/05-review.png) | [查看](dark/05-review.png) |
| 操作记录与检查结果 | [查看](light/06-activity.png) | [查看](dark/06-activity.png) |

## 设计来源

内置 `image_gen` 以第一版的 `docs/assets/plugins/remote/03-docker.png` 为参考，生成一张[浅色概念稿](concept.png)。下面保留本次使用的完整提示词。两套最终界面使用独立的 HTML、CSS 和 SVG 在浏览器中绘制，十二张高清图由同一份离线预览导出。图标采用 JanusX 仓库中的标识和 Lucide 图标，Lucide 许可随预览文件附带。

```text
Use case: ui-mockup. Redesign the supplied JanusX Remote desktop app screenshot as a beautifully restrained, pixel-sharp LIGHT mode native Codex desktop workspace. This is an edit of this exact screen with the same user task and same information. Full-bleed 16:10 app screenshot. Preserve the three-column hierarchy: 17% wide sidebar, Codex conversation panel, right Remote inspecting panel. Maintain the existing Chinese copy and sample numbers accurately. No frame outside the app.
Art direction: Quiet native software, compact editorial layout, typography and alignment first, familiar Codex app minimalism. The entire app is flat, neutral monochrome. Off-white #F7F7F7 sidebar, paper-white #FFFFFF main and right surfaces with ultra subtle thin dividers, near black #191919 labels, quiet midgray secondary text, matte gray fills. Absolutely no purple or mint, gradients, lighting effects, floating dashboard cards, thick outlines, decorations, halos, glossy surfaces or colored icon backplates. No 3D objects. Only tiny status dots have a restrained forest-green color, stopped is gray. Monochrome gray Windows window controls (minimize, maximize, close) at TOP RIGHT. No mac traffic lights. Finely drawn thin consistent outline icons at 16 px. Make the window breathe with generous margins and calibrated whitespace. Small JanusX wordmark.
Left: top JanusX brand, sidebar toggle, then 新建会话 and 会话历史. Heading 工作区, Atlas folder, 开发调试 / 代码评审 / 远程部署 in a tree. Selected item is flat light-gray highlight without a border. Small gear 设置 in bottom left.
Middle: title 远程部署 and a tiny gray connected server tag “Atlas 测试机”, top right toolbox control. User text 检查测试机上的 Docker 容器。 in a flat light gray bubble, then the mono Codex mark and label, a quiet inline tool activity row “已读取 4 个容器” with tiny chevron. Answer “3 个容器运行中，1 个已停止。” and “nginx 正常运行，端口为 8080。” Text link “查看 nginx →”, copy icon, timestamp. Lower edge a modern Codex white composer with a hairline gray border and one small shadow, placeholder “描述任务，或输入 / 查看指令” and plus, gpt-5.4, tiny arrow-up in solid black circle. No repeated frames, remove oversized text.
Right: clean “Remote” toolbar with monitor icon, expand and close. Compact server identity row with dropdown “Atlas 测试机” and gray lock “只读”; “192.0.2.24 · SSH” secondary. A light plain selector “WSL2 / Ubuntu 24.04”. Precise tabs “概览   Docker   文件   终端   记录”, active Docker gets thin BLACK underline. One beautifully aligned unboxed metrics row: CPU 24%, 内存 3.2 / 8 GB, small sharp fine-lined monochrome ink sparklines with subtle real uneven data, zero glow or area gradients. Below a carefully aligned flat list “容器 4” search and refresh icons, column labels 名称 / 镜像 / 状态, four rows: nginx nginx:1.27 运行中, api atlas-api:2.1 运行中, redis redis:7.4 运行中, worker worker:2.1 已停止. Only tiny muted green dots for 运行中. Selected nginx row soft neutral gray. Bottom compact details nginx 8080 → 80, subtle “查看日志” and solid black “配置文件” buttons. Quiet footer “已绑定当前会话” and “10:42:08”. Do not add any filler copy. No garbled Chinese. No banners or hardware mockup. Calm, sober and precise.
```
