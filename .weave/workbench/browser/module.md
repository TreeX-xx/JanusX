---
id: workbench-browser
role: module
state: confirmed
inputs:
  - src/main/browser/surface-manager.ts
  - src/main/browser/control-service.ts
  - resources/macos/WindowPreview.swift
  - src/main/ipc/window-preview.ts
  - src/main/windows/window-preview.ts
  - src/main/computer/preview.ts
  - src/main/computer/codex-preview.ts
  - src/main/terminal/codex-conversation.ts
  - src/main/notifications/agent-turn-sentinel.ts
  - src/renderer/src/lib/preview-anchors.ts
  - src/renderer/src/components/WindowPreview.tsx
  - tests/unit/window-preview.test.ts
  - tests/unit/window-preview-panels.test.ts
  - tests/e2e/window-preview.spec.ts
---
# 内置浏览器与桌面控制

管理网页在工作台中的嵌入、独立浏览、元素选取，以及会话获准调用的浏览器和桌面操作。

## 页面与授权
<!-- weave: architecture id=structure -->

页面管理器持有浏览实例，工作台负责尺寸、位置和遮挡。浏览器控制面向指定页面，系统桌面控制独立授权。选取元素可加入会话草稿，后续编辑受目标会话权限限制。

## Codex Live 窗口预览
<!-- weave: architecture id=window-preview -->

macOS 14 及以上用独立子窗口显示 Codex Live。每个可见会话在自身内容区右上角显示一个小窗，沿上边和右边各留 12 个逻辑像素，不创建工作区标签。鼠标靠近时显示暂停、换窗和关闭按钮。切走会话时销毁子窗口并停止采集，切回时按会话恢复选择。暂停与关闭预览不影响控制任务。

Janus 电脑控制选定窗口后，按会话编号跟随目标。终端通过 JanusX 电脑控制 MCP 连接时，可透传本次启动的临时标识来绑定对应分屏。

JanusX 内的 Codex 首次成功调用 Computer Use 的 `cua_repl.js` 后，对应分屏自动弹出小窗。托管会话从 app-server 接收当前线程和轮次的工具事件。普通终端要求启动钩子显式携带终端编号，只读取当前线程和根轮次新增的工具完成记录。独立运行的 Codex、历史记录和只按工作目录匹配的通知不会触发预览。

工具返回的窗口标题和应用名能唯一匹配系统窗口时，小窗自动显示实时画面。仅有截图或增量信息时保留已确认的窗口。目标不明确时小窗等待后续信息，也可手选。手选后本轮停止跟随，关闭后本轮不再自动弹出。自动小窗在正常轮次结束约 3 秒后关闭，手动打开的预览独立保留。

所有可见预览共用一个 ScreenCaptureKit 进程。每帧按窗口编号和进程身份核对目标，窗口消失后要求重试或重选。目标完整位于单个显示器且只有一个可识别的官方光标时一同采集，其余情况只显示目标窗口。光标可能停留，也可能落入多个重叠窗口，不能用来推断会话归属或任务状态。
