# JanusX Remote 高保真设计稿

六张图均由内置 image_gen 工具生成，供界面评审使用。服务器、指标和操作结果均为模拟数据。用浏览器打开 [index.html](index.html)，按左右方向键或数字键 1 至 6 切换。点击工具栏中的指针图标可以查看操作区域。

以下保留每张图生成时的原始提示词及参考图，按预览顺序排列。第 2、4、5 张使用第 3 张作为视觉参考。

## 01-connect.png

参考图为 [JanusX 工作台](../../readme/zh-CN/workbench.png)。

```text
Use case: ui-mockup. Generate one flat, extremely crisp high-fidelity software interface screenshot for “JanusX Remote”, a Chinese desktop developer and AI workspace, on a 16:10 widescreen canvas. Use the supplied JanusX screenshot as reference for the shell only. Expert dark mode product design, restrained graphite, precise thin separators, curved input composer, slim Lucide outline icons, a dark muted aubergine gradient on the narrow left sidebar, near black chat area and right panel. Beautiful polished typography, readable Simplified Chinese, consistent alignment and breathing room. No backdrop or padding outside the app, no laptop frame, no 3D perspective, no captions or watermarks.
Show one real user flow for adding a server, with absolutely no other protocol besides SSH. Left sidebar about 17% width, “新建会话”, “会话历史”, “工作区”, project “Atlas”, selected session “远程部署”, bottom JANUSX logo. Center about 43% area is Codex conversation with top title “远程部署”, a single user bubble “连接测试服务器，检查 Docker。” and concise assistant “请先在右侧添加服务器。” A quiet dark text composer at the bottom with “输入消息” and rounded send arrow. The right 40% is the hero, a full-height integrated Remote tool pane with top small monitor icon, “Remote” heading, plus maximize icon and close. Elegant empty-state illustration at top of right pane: a small premium editorial isometric miniature stack of three graphite server blades, mint LED dots, connected via one thin mint line to a tiny terminal. Under it a carefully typeset panel titled “添加服务器”. Form with readable text fields, labels and exact contents: “主机地址” value “192.0.2.24”, “用户名” value “ops”, “密码” masked with dots and eye icon. Single small collapsed chevron row “高级设置” with “SSH · 22” right. Show one checkmarked option “绑定当前会话”. Single calmly bright mint-green full-width primary button “测试连接”. Place four-square toolbox glyph in the upper right of titlebar. Nothing busy, no filler microcopy, no incorrect text, no extra panels. Use clear neutral white text on black. No real hostname, no real credentials.
```

## 02-overview.png

参考图为 [03-docker.png](03-docker.png)。

```text
Use case: ui-mockup. Edit this Chinese JanusX Remote desktop screenshot into a sibling state for the Overview tab, with partial connectivity. Keep exact 16:10 aspect, same pixel-precise sharp white Chinese typography, same top toolbars, entire plum left sidebar, chat composer and top of right panel with Atlas 测试机 192.0.2.24 connected SSH and lock 只读. Do not change the shell. This is a realistic dark-mode desktop app. No illustration, no marketing text.
Center conversation: simple user bubble “检查测试机的运行环境。” then Codex avatar with gray label. Compact folded green check row “环境检查完成”. Two short assistant paragraphs “SSH 已连接，文件传输可用。” and “Windows 上的 Docker 引擎暂时不可用。” Then “已发现正在运行的 WSL 环境，可切换后检查。” One dark outline arrow button “查看运行环境 →”. Timestamp 10:41. Plenty of vertical whitespace.
Right Remote pane: keep first host row with online dot and all details from the reference. Change target selector to Windows four-pane glyph with “Windows” and chevron. Same five tabs “概览    Docker    文件    终端    记录”, mint underline under 概览 only. Replace the content below these tabs. Keep the two small CPU and 内存 sparkline cards from the reference but update to CPU 18% and 内存 6.4 / 16 GB. Below compact bold heading “连接状态”. Three simple single-line flat rows separated by hairlines. Row 1 terminal line icon “SSH” on left, mint dot “已连接” on right. Row 2 folder line icon “SFTP” on left, mint dot “可用” on right. Row 3 cube icon “Docker Desktop”, small amber dot and “引擎不可用” on right. In a quiet charcoal low-contrast inset card underneath show one compact muted line “无法打开本机 Docker 管道” and a small amber warning triangle.
Below: heading “其他运行环境”, one substantial selectable inline row with outlined box icon, “WSL2  /  Ubuntu 24.04”, green dot with label “运行中” and a slim rounded outlined “切换” button. No additional servers, no more tabs, no containers. Only tiny green link “已绑定当前会话” left and clock 10:41:36 right at the very bottom. Gentle contrast, calm and refined, no big warning hero. All UI in sharp clean Simplified Chinese, preserve all provided text verbatim.
```

## 03-docker.png

参考图为 [01-connect.png](01-connect.png)。

```text
Use case: ui-mockup. Edit the supplied desktop UI image into the SECOND SCREEN of the SAME Chinese application after successful SSH connection to a Windows host, now showing a Docker engine running inside Ubuntu on WSL2. Exact, restrained, professional pixel-perfect desktop app screenshot, gorgeous typography. Same 16:10 full-bleed canvas, identical sidebar width 18%, center chat width 41%, right Remote panel width 41%, dividers, toolbar, logo, fonts, spacings, margins, title, selected project Atlas / 远程部署 and chat composer. Preserve the entire left sidebar, window header, the right “Remote” titlebar and bottom input box EXACTLY. Remove the server illustration and the whole form. For small text prioritize flawless crisp legible Simplified Chinese over detail. Do not show any setup form, desktop wallpaper or anything outside the app. No multiple windows.
Center conversation, generous space. A user message in a dark right-aligned rounded bubble “检查测试机上的 Docker 容器。” Beneath it the Codex icon and Codex label, compact gray folding tool row with green check “已读取 4 个容器” then the assistant response on two lines “3 个容器运行中，1 个已停止。” and “nginx 正常运行，端口为 8080。” Emphasize nginx in a small mono code pill. One bordered action “查看 nginx  →” and then subtle timestamp 10:42. The bottom composer remains IDENTICAL to reference.
The right panel is the visual focus. Beneath Remote header an elegant wide rounded charcoal server selector row with server glyph, green online indicator, bold “Atlas 测试机” with dropdown caret, second line “192.0.2.24  ·  SSH” and a subtle small lock icon with “只读” at right. Below it a quiet secondary slim row with Linux cube glyph “WSL2  /  Ubuntu 24.04” and a little down-chevron. Then clean compact horizontal tabs “概览    Docker    文件    终端    记录”, Docker active with precise mint text + short underline. Below a single row with two equal mini performance charts: subtle slate edges, clear labels “CPU   24%” with thin smooth mint sparkline area curve and “内存   3.2 / 8 GB” with lavender sparkline area curve. These look like beautifully crafted real time metrics, do not overdecorate.
Next a compact heading “容器  4” and at right outline search and refresh icons. Exactly four spacious streamlined rows with consistent tiny outlined cube icons, names, version and status dots, rightmost ellipses menu aligned. First row nginx is selected, subtle mint-tinted background. Typeset precisely as:
nginx      nginx:1.27       green dot 运行中
api        atlas-api:2.1    green dot 运行中
redis      redis:7.4        green dot 运行中
worker     worker:2.1       gray dot 已停止
Directly below the selected list, a separated footer section with the nginx details “nginx” plus tiny muted “8080 → 80” and two equal dark outline buttons with icons “查看日志” and “配置文件”. Tiny bottom status line with green linked-chain icon “已绑定当前会话” on left and clock “10:42:08” at right. Keep modest whitespace and precise alignment, no more text or unrelated data. All text in Chinese, clean legible weights and sharp technical fonts.
```

## 04-terminal.png

参考图为 [03-docker.png](03-docker.png)。

```text
Use case: ui-mockup. Create a pixel perfect screenshot of another state of the SAME Chinese JanusX Remote developer app. Start from the supplied reference. Keep its 16:10 framing, left sidebar, top bars, margins, colors, title, composer, logo and the top of the right pane with Atlas 测试机, SSH address, lock 只读, WSL2 / Ubuntu 24.04 selector EXACTLY as is. Change the chat thread contents and the body of the right pane to a read-only terminal transcript for the selected nginx container. No actual interactive shell prompt or text entry in the terminal, it is a recorded view. No other screens or windows. Pixel-perfect Simplified Chinese.
Center user bubble “检查 nginx 日志，看看上传为什么失败。” Codex title row. Green checked tool row “已读取最近 3 条日志”. Assistant response concise: “上传请求返回了 413。” and “nginx 的请求体上限为 10 MB，建议检查配置。” Make 413 a visually distinct small amber inline monospaced pill. One slim outlined button with a file icon, “查看配置文件 →”. Timestamp 10:43. Keep composer identical.
Right panel has the five tabs “概览    Docker    文件    终端    记录”. Select the fourth 终端 tab with mint underline. Replace charts, list and previous container details with this simple elegant terminal. One toolbar row with small terminal glyph and bold “nginx” and muted “容器日志”, and copy and expand glyphs at far right. Then a spacious near-black recessed terminal log area with slim border and rounded 10px corners taking most of the panel body, real technical monospace, nicely spaced. At its top left show a small gray label "最近 3 条" and near top right a tiny mint status dot and "已完成". Three compact spaced rows of monospace log data, precise consistent columns, muted grey timestamps and bright understated status codes. Render exactly:
10:42:18    GET    /health       200
10:42:29    POST   /upload       413
10:42:36    GET    /health       200
Color 200 mint, and the entire second line with a subtle amber-tinted background and amber 413. Below a hairline, an amber warning icon and single amber monospace line “413 Request Entity Too Large”. A small footnote “已隐藏敏感字段”. Blank breathing room. Then beneath the bottom edge of the log panel, a clean full width action button, dark gray with a file icon and white text “查看配置文件 →”. No other actions. Exact footer “已绑定当前会话” and clock “10:43:08”. Keep everything else consistent with the reference; same scale and Chinese typography. Make the product beautiful and realistic, elegant and restrained.
```

## 05-review.png

参考图为 [03-docker.png](03-docker.png)。

```text
Use case: ui-mockup. Edit the supplied screenshot to the next state in the EXACT SAME “JanusX Remote” dark desktop application. The entire left sidebar, window header and logo, center chat toolbar and bottom input composer, the top area of the Remote right pane with its title, Atlas 测试机, SSH address, lock 只读, WSL2 / Ubuntu 24.04 selector, and the bottom status bar must remain identical to the reference in location, text, colors and size. Preserve the full-width 16:10 screenshot layout. Only update the conversation and the panel under the WSL2 selector. The user is reviewing ONE proposed configuration change, still pending approval, no action executed. Professional precise typography and faithful Chinese copy. All within the existing right sidebar, no modal covering the chat.
Center conversation: user bubble “把 nginx 上传限制调到 100 MB。” Codex label with icon, compact green check tool row “已读取 nginx.conf”, assistant text “当前限制为 10 MB。已准备好修改，等待你确认。” Display a neat one-file change card with thin charcoal rounded border, a file glyph, “nginx.conf” followed by small green +1 and red −1 at the top, then folder path “/srv/atlas/nginx/” and a footer row of a tiny amber clock icon “等待审批” at left, outlined “查看差异 →” at right. Then timestamp 10:44. Bottom composer exactly as before.
Right panel: horizontal tabs “概览    Docker    文件    终端    记录”, 文件 is now active with short mint underline. Replace all charts, container list and container details with a beautifully designed high-fidelity source code diff review. Top breadcrumb with folder glyph “/srv/atlas/nginx/” then file icon “nginx.conf”. A small section header “变更预览” with subtle +1 −1 at far right. Dark code panel using monospaced text at comfortable size and thin grey line numbers. Exactly these five meaningful code lines (first and last are context lines). Show one dark rose-red deletion highlighted across full width with a minus icon, one dark mint-green addition highlighted across full width with a plus icon, remaining code neutral light gray. Code:
server {
    listen 80;
−   client_max_body_size 10m;
+   client_max_body_size 100m;
}
Then a subtle outlined section with a shield check icon and white heading “本次授权范围”, with two clear rows “修改 1 个文件” and “校验通过后重载 nginx” with small check icons. Beneath, small muted text “失败时恢复原配置”. Paired buttons on one line, smaller secondary charcoal “拒绝” and primary wide mint-green button with dark label “仅批准本次”. Footer linked icon “已绑定当前会话” and clock “10:44:16”. Keep inputs and text crisp. No additional copy, explanations, decorations, other panels or banners. Make all Chinese exact and all spelling in the two changed lines perfectly correct, especially client_max_body_size.
```

## 06-activity.png

参考图为 [05-review.png](05-review.png)。

```text
Use case: ui-mockup. Next screen in exact same Chinese desktop app as the supplied reference, a true full bleed flat screenshot. Preserve the entire left sidebar, top toolbars, center composer, server dropdown for Atlas 测试机, SSH, 只读, WSL2 / Ubuntu 24.04, panel widths, colors and icons without any change whatsoever. Keep 16:10 widescreen. Only redraw the chat thread and right pane tab body. This screen shows a completed, verified, user-approved action for nginx capping requests at 100 MB. Professional dense but approachable technical software in Chinese, with consistent type sizes and readable short text.
Center chat: same user bubble as reference “把 nginx 上传限制调到 100 MB。” followed by Codex avatar and label. Green check tool row “已完成 4 项检查” and response in two short lines “nginx 已重载，上传限制为 100 MB。” and “健康检查通过，其他容器未受影响。” Then a neat soft dark card with small mint-green circled check “操作成功” at left, a tiny operation ID “#A-042” at right. A separate line with “nginx.conf” and muted “10 MB   →   100 MB” in monospace. Bottom of the card a button “查看记录 →”. Normal copy icon and time “10:45”. Keep air between this and composer.
Right pane keep five horizontally aligned tabs “概览    Docker    文件    终端    记录”. Select the last tab 记录 with mint underline. Replace previous diff and approval block with an operations timeline. A small header “操作记录” with a compact filter icon and “全部” on right. Below it a single expanded dark graphite task panel with very fine border and rounded corners. Top section shows small green check in circle, bold “更新 nginx 配置” and small green success state “已完成”. Secondary subheading “#A-042    ·    Codex    ·    10:45:02”. Inside this section render a beautiful four step vertical timeline. Thin mint tinted connecting line on left between 4 small green checked circles. Four short titles left aligned with soft grey time on each right:
“备份原配置” 10:44:56
“写入并校验配置” 10:44:58
“重载 nginx” 10:45:00
“健康检查通过” 10:45:02
A dark inset monospaced result block below the timeline with tiny green single dot and “GET /health    200 OK    24 ms”. Compact neutral button "查看差异" with file icon at bottom of this card. Below, a subdued line “更早” and two smaller flat rows “读取 nginx.conf” and “查询容器列表” with timestamps 10:44 and 10:42 and a check on the left. Footer chain icon “已绑定当前会话” and clock “10:45:02”. Do NOT duplicate events, do not add other text, never show approval buttons here. Text fully legible with ample spacing; mint accents match the reference.
```
