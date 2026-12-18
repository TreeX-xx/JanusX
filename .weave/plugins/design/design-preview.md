---
id: plugins-design-design-preview
role: requirement
state: confirmed
progress:
  stage: active
  summary: 已能打开页面、选取元素并附到会话，跨会话复用和原文件回写流程仍待收尾。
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
    expect: 在终端 A 打开手机工作台并选中一个元素，在终端 B 打开设置页。「设计」可见时来回切换终端，画布分别显示各自的文件，分栏宽度保持，回到 A 后可见原选区和草稿。在工具区选中浏览器，从 A 切到 B，再点「设计」，验证浏览器一直显示到用户点击为止，随后打开 B 的设置页。
  ac-4:
    expect: 在会话输入框打字期间触发热更新，输入焦点和草稿保留。引入编译错误后，预览区显示错误摘要，仍可在原会话提出修复。编译成功后预览自动恢复。
  ac-5:
    expect: 在尚未发送消息的会话从工具箱打开「设计」，再从已常驻的入口点击一次。右侧只有一个预览面板，可以查看已有页面或看到无页面可预览的状态，左侧可以继续输入。
  ac-6:
    expect: 在另一会话先讨论并修改页面，工作台保持原布局。明确要求「给我看看这一版」后，预览在该会话展开。准备期间关闭面板，随后页面就绪或再次保存源码，面板保持关闭。用户主动打开后看到最新结果。
  ac-7:
    expect: 将一份设计保留为设计资源并完成首次修改。结束原会话、重启应用后，从资源列表选回这份设计，继续修改并看到首次修改后的内容和本轮结果。
  ac-8:
    expect: 将已有工作树的页面保存到设计库，通过系统文件管理器找到原源码入口。继续设计后，改动写回该文件。归档条目后，项目中的源码和素材仍可正常使用。
  ac-9:
    expect: 在 macOS 从空白新建独立设计，分别使用默认位置和自选目录。通过 Finder 定位其普通文件夹，核对源码与引用素材。重启后从设计库打开，仍可修改该文件夹中的内容。离线创建、移动与多终端验收
  ac-10:
    proof:
      basis: 57ee5e6bb18992f255be3dc27b3e6f264f4c3eb9ded78d275e10fce2a0fb1015
      method: "运行 tests/e2e/desktop-design.spec.ts 的受管终端桌面用例。检查交互换装、设计选取、固定和更新批注、跨会话与首页往返、删除批注、主动引用及终端未自动提交。"
      result: pass
    expect: 通过受管会话内部接口打开 Janus 形象。默认「交互」可换装。切到「设计」点选另一形象，只更新选区。往返主页后仍保留组件和选择。点「引用到会话」才将元素定位加入草稿。桌面验收
  ac-11:
    expect: 普通 Vite React 项目可预览具名组件、切换导出、重启断开的服务，并重新定位或移除失效条目。主题变更与保留期内的会话往返保持当前组件状态。内部接口切换目标后关闭旧保存表单。桌面验收
  ac-12:
    expect: 在工具区将浏览器与「设计」分屏，两边同时可见、均可操作。切换到打开另一份设计的终端，设计栏显示对应文件，浏览器保留原网页和分屏位置。合并回同一栏后，可通过标签切换两者。
  ac-13:
    proof:
      basis: 6d73094e2155b3a0fdbb62ad97105df45c57a8c6112b0e249f48a341285c56a5
      method: "运行桌面测试 tests/e2e/desktop-design-formats.spec.ts，检查静态 HTML 和关联样式、Vue 组件、React 项目路由热更新，逐一连续点选 SVG 笔画，核对画布尺寸及终端引用。"
      result: pass
    expect: 无 npm 依赖的工作树可打开静态 HTML，修改入口或相对样式后画布更新。Vue 单文件组件保存后热更新。组件、HTML 和项目页面均能精确点选 SVG 笔画并引用到当前终端。桌面验收
  ac-14:
    expect: 保存包含查询参数和锚点的项目路由，关闭设计后原服务仍响应。以同一配置重启服务并更换端口后，设计库重新打开该路由。桌面验收
---
# 会话中的设计预览与元素选择

用户从当前工作树打开组件、HTML 或本地页面。代码变化后查看预览，选取元素并送入目标会话的草稿。设计记录可跨会话访问。

## 预览服务和会话
<!-- weave: architecture id=preview -->

工作树决定源文件与运行服务，视图负责元素定位。发送前允许用户确认目标会话。关闭预览不应丢失源文件、设计条目或会话草稿。
