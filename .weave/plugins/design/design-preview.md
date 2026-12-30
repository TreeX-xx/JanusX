---
id: plugins-design-design-preview
role: requirement
state: confirmed
progress:
  stage: active
  summary: "已在正式设计插件和宿主接入设计稿、AI 生图、素材库和三种新建方式。桌面实测覆盖缩略图、项目与独立文件创建、设计和交互切换、编辑、换图、批注、草稿引用、历史版本及跨会话重开。已用模拟会话验证生图请求入队和结果归档，真实模型生成与发布升级尚未验证。"
rules:
  - workbench-splits
sources:
  - path: .weave/blueprint/documents/assets/requirements-373a503e.md
    at: 会话中的设计预览与元素选择 · 旧版勾选 10/14
    sha256: 67e07e25c4014c1eb30cfe7b739adf663c84a4059da9641ad902bb9187339e34
inputs:
  - plugins/design/src/DesignPreview.tsx
  - tests/e2e/desktop-design-formats.spec.ts
  - plugins/design/manifest.json
  - src/renderer/src/design/DesignIcon.ts
  - tests/e2e/desktop-design.spec.ts
  - plugins/design/src/standalone-library.ts
checks:
  ac-1:
    expect: 在已启用热更新的 React 和 Vue 项目中，分别打开开发预览。通过终端会话修改该工作树的页面源码，保存并编译成功后，同一预览自动显示修改结果。
  ac-2:
    expect: 在同一会话连续要求调整页面布局、间距和窄屏表现。每次看到结果后可直接提出下一次修改，验收全程无需点选控件、重开预览或把样稿转写到正式页面。
  ac-3:
    expect: 在终端 A 打开手机工作台并选中一个元素，在终端 B 打开设置页。「设计」可见时来回切换终端，画布分别显示各自的文件，分栏宽度保持，回到 A 后可见原选区和草稿。在 A 选中浏览器，从 A 切到 B 恢复 B 的「设计」和设置页，切回 A 恢复浏览器。主动跨会话固定浏览器时保持浏览器可见。
  ac-4:
    expect: 在会话输入框打字期间触发热更新，输入焦点和草稿保留。引入编译错误后，预览区显示错误摘要，仍可在原会话提出修复。编译成功后预览自动恢复。
  ac-5:
    expect: 在尚未发送消息的会话从工具箱打开「设计」，再从已常驻的入口点击一次。右侧只有一个预览面板，可以查看已有页面或看到无页面可预览的状态，左侧可以继续输入。
  ac-6:
    expect: 在另一会话先讨论并修改页面，工作台保持原布局。明确要求「给我看看这一版」后，预览在该会话展开。准备期间关闭面板，随后页面就绪或再次保存源码，面板保持关闭。用户主动打开后看到最新结果。
  ac-7:
    proof:
      basis: 3a0ea444c3bdee1d6ce7dc482da59b5751a21d16009214bc5426c3279bf42f32
      method: "运行 desktop-design.spec.ts 的重启用例。在工作树内热更新到第三版并保存，结束终端、重启应用后通过带封面的卡片进入，确认原内容仍在，再用新终端改成第四版并核对更新后的封面。"
      result: pass
    expect: 将一份设计保留为设计资源并完成首次修改。结束原会话、重启应用后，从资源列表选回这份设计，继续修改并看到首次修改后的内容和本轮结果。
  ac-8:
    proof:
      basis: 06573f92aea1b9bcc8dd6e6a645b73b9bd639ea71fb75f5b3a5a124755e71503
      method: "运行 desktop-design.spec.ts 的工作树用例，在 Electron 中截获显示源文件操作传给 shell.showItemInFolder 的路径，断言为原工作树文件。继续编辑并移除卡片，读取原文件核对第四版，确认已打开的组件仍可交互。"
      result: pass
    expect: 将已有工作树的页面保存到设计库，通过系统文件管理器找到原源码入口。继续设计后，改动写回该文件。归档条目后，项目中的源码和素材仍可正常使用。
  ac-9:
    proof:
      basis: 550555a70a2f8a9b40de0fc8a4fc47cf36f86fbc99d5a100e1b18a7e20f52be5
      method: "在 macOS 离线运行 desktop-independent-design.spec.ts，使用默认与自选目录创建同名作品，核对调用 Finder 接口的目标路径、App.tsx 与引入的 Label.tsx。移动目录、重启并重新定位，在两个终端预览修改结果，移除登记后重新打开。"
      result: pass
    expect: 在 macOS 从空白新建独立设计，分别使用默认位置和自选目录。通过 Finder 定位其普通文件夹，核对源码与引用素材。重启后从设计库打开，仍可修改该文件夹中的内容。离线创建、移动与多终端验收
  ac-10:
    proof:
      basis: 63f2f279f6149b5dbc1e819f8dd27581afc247b650689d07a95e410c0c6d8531
      method: "运行 desktop-design.spec.ts 受管终端用例，验证 Janus 换装与选取分离，返回设计主页检查缩略图，重入画布核对勾选、批注与草稿，按 Enter 前没有提交。"
      result: pass
    expect: 通过受管会话内部接口打开 Janus 形象。默认「交互」可换装。切到「设计」点选另一形象，只更新选区。往返主页后仍保留组件和选择。点「引用到会话」才将元素定位加入草稿。桌面验收
  ac-11:
    proof:
      basis: 71924c500f82b37fab619b5eb06059affefd5384fa14e10da310b09d1697b24c
      method: "运行 desktop-design.spec.ts 的 React 和受管终端用例，验证切换导出、断线重试、切换主题与会话、按 Enter 打开卡片定位已移动文件，以及内部切换时关闭保存表单。"
      result: pass
    expect: 普通 Vite React 项目可预览具名组件、切换导出、重启断开的服务，并重新定位或移除失效条目。主题变更与保留期内的会话往返保持当前组件状态。内部接口切换目标后关闭旧保存表单。桌面验收
  ac-12:
    proof:
      basis: ce007f45c550a685a952ee72e4375325d11787555edcd159dfc0ec66f9cdebc0
      method: "在 desktop-design.spec.ts 的受管终端用例中把设计拖到浏览器旁，切换终端、收起和恢复工具区后核对网页草稿与设计内容，合并窗格并检查标签。"
      result: pass
    expect: 在工具区将浏览器与「设计」分屏，两边同时可见、均可操作。切换到打开另一份设计的终端，显示该终端的设计与布局。切回原终端，浏览器保留原网页和分屏位置。合并回同一栏后，可通过标签切换两者。
  ac-13:
    proof:
      basis: d7242da97479e2066db0e6f7ecba788209645294170c403fb9ba9be0d5673e61
      method: "在 desktop-design-formats.spec.ts 打开纯 HTML，分别修改样式和页面，更新 Vue 与 React 路由页面，核对三种预览选中 SVG 笔画后写入的终端引用。"
      result: pass
    expect: 无 npm 依赖的工作树可打开静态 HTML，修改入口或相对样式后画布更新。Vue 单文件组件保存后热更新。组件、HTML 和项目页面均能精确点选 SVG 笔画并引用到当前终端。桌面验收
  ac-14:
    proof:
      basis: a54b0cea1b23f2652c84cf3f23dd216ad4fa7990877a929dcba58caa13cdd243
      method: "运行 desktop-design-formats.spec.ts，保存含参数和锚点的路由后关闭面板，确认原服务可访问。更换端口重启，在设计库点卡片核对新来源、查询和锚点。跳到其他路由不覆写原封面。"
      result: pass
    expect: 保存包含查询参数和锚点的项目路由，关闭设计后原服务仍响应。以同一配置重启服务并更换端口后，设计库重新打开该路由。桌面验收
  ac-15:
    proof:
      basis: f3da6f92c72b4d3e8bc72f1b160f671673ec132f5ad806202fed8300c8fef890
      method: "在 Electron 运行 desktop-design、desktop-design-formats 和 desktop-independent-design 用例，核对保存后重启无画布也能读到 320px 封面、编辑后刷新、旧条目补图、同名作品区分、悬停及键盘移除后源码保留。另用九份示例实测 788、448 和 320px 面板分别为三、二和单列，检查明暗主题、16:10 图片和日期。"
      result: pass
    inputs:
      - plugins/design/src/DesignHome.tsx
      - plugins/design/src/DesignGallery.tsx
      - plugins/design/src/IndependentLibrary.tsx
      - plugins/design/src/DesignPanel.module.css
      - plugins/design/src/DesignPanel.tsx
      - plugins/design/src/client.ts
      - plugins/design/src/design-covers.ts
      - tests/e2e/desktop-independent-design.spec.ts
    expect: 设计库和独立设计按面板宽度排列卡片，显示 16:10 预览、名称和日期。保存或从画布回到主页时更新对应作品的本地封面。重启后无需启动预览服务即可看到小图。旧条目首次打开后补图，移除登记时保留源文件。悬停或键盘聚焦卡片可操作移除。
---
# 会话中的设计预览与元素选择

用户从当前工作树打开组件、HTML 或本地页面。代码变化后查看预览，选取元素并送入目标会话的草稿。设计记录可跨会话访问。

## 预览服务和会话
<!-- weave: architecture id=preview -->

工作树决定源文件与运行服务，视图负责元素定位。发送前允许用户确认目标会话。关闭预览不应丢失源文件、设计条目或会话草稿。
