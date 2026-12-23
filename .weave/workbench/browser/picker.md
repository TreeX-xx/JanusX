---
id: workbench-browser-picker
role: requirement
state: confirmed
progress:
  stage: done
  summary: 可从浏览器或 HTML 预览选取页面元素，附到会话草稿后再发送给 AI。
sources:
  - path: .weave/blueprint/documents/assets/requirements-373a503e.md
    at: 从预览选中元素并交给 AI 修改 · 旧版勾选 6/7
    sha256: 67e07e25c4014c1eb30cfe7b739adf663c84a4059da9641ad902bb9187339e34
inputs:
  - src/renderer/src/components/viewers/HtmlPreviewFrame.tsx
  - src/renderer/src/components/viewers/HtmlViewer.tsx
  - src/renderer/src/lib/editor/document.ts
  - src/main/browser/surface-manager.ts
  - tests/e2e/element-picker-desktop.spec.ts
checks:
  ac-1:
    expect: 内置浏览器页内可进入选取模式：悬停高亮、点击选中、Esc 退出。退出后页面无脚本残留，选取模式外无注入。
  ac-2:
    proof:
      basis: e5215e76241130ee180e3f0d2c5704e4f220cff55cd8f3d96ed320cd1f8baca2
      method: "Windows 上运行 tests/e2e/element-picker-desktop.spec.ts 首项桌面用例。浏览器和禁用脚本的 HTML 分栏预览均测试选取，校验元素引用、Esc 和缩放坐标。含中文、表情和 CRLF 的文件中，核对源码选区精确等于第二个 Buy 按钮的完整标签。"
      result: pass
    expect: HTML 预览提供同一交互与同一 payload 格式。选中后，内置编辑器可在同一文件中高亮元素所在的源码段。
  ac-3:
    expect: 选中结果以元素引用芯片进入会话输入（含 selector、outerHTML、计算后 CSS、bbox 与高亮截图），与用户指令一同送达 AI。
  ac-4:
    expect: AI 以元素引用在工作区定位对应源码并完成修改。本期定位手段为文本检索。
  ac-5:
    expect: 修改后可在同一预览面刷新看到效果，闭环不切换到外部浏览器。
  ac-6:
    expect: 在各引擎已支持的本地平台上，分别验证 Janus、Codex、Claude Code、OpenCode、Pi、DeepSeek Harness 和 Antigravity CLI 的会话输入。同时打开两个会话，确认只有目标草稿收到引用并保留原有文字，提交后核对各引擎实际收到的元素描述及截图传递方式。
  ac-7:
    expect: 同时打开 A、B 两个会话并选中 A。直接点选元素后，A 的草稿自动追加引用。通过下拉指定 B 后，本次引用进入 B 的草稿。工作台仍选中 A 时，再次直接点选的引用进入 A。三次点选都由用户自行发送草稿。
---
# 从预览选中元素并交给 AI 修改

用户在预览中点选目标，将元素上下文附到当前会话。发送前可查看或移除引用，修改后能回到预览核对。
