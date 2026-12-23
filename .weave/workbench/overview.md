---
id: workbench-overview
role: requirement
state: confirmed
progress:
  stage: done
  summary: "双屏精简标题栏，四格和六格保留分区。标题和侧栏会话拖入中央可交换，支持还原。已核对深浅色预览，186 项单元测试和 78 项工作台浏览器测试通过。听写使用模拟识别结果。"
inputs:
  - src/renderer/src/components/AgentComposer.tsx
  - src/renderer/src/components/AgentSessionPane.tsx
  - src/renderer/src/components/AgentSessionPane.module.css
  - src/renderer/src/components/Sidebar.tsx
  - src/renderer/src/hooks/useWorkspaceSidebar.ts
  - src/renderer/src/components/WorkspaceSidebarToggle.tsx
  - src/renderer/src/components/QuickSplit.tsx
  - src/renderer/src/components/QuickSplit.module.css
  - src/renderer/src/App.tsx
  - src/renderer/src/components/right-tools/RightDock.tsx
  - src/renderer/src/lib/pane-tab-drag.ts
  - src/renderer/src/components/TerminalArea.tsx
  - src/renderer/src/components/TerminalArea.module.css
  - src/renderer/src/lib/quick-split.ts
  - src/renderer/src/stores/workspace.ts
  - src/renderer/src/i18n/locales/zh-CN/common.json
  - src/renderer/src/i18n/locales/en/common.json
  - tests/unit/quick-split.test.ts
  - tests/e2e/quick-split.spec.ts
  - tests/e2e/fixtures/dictation.ts
  - tests/e2e/island-harness/workbench-load.tsx
rules:
  - workbench-splits
  - workbench-conversation-dictation
checks:
  ac-1:
    proof:
      basis: d522c67931652ebffbc630d5bfdc5dad38b0da1c3726afddad41b8fa0bba71bb
      method: "运行 quick-split.spec.ts 的单击、键盘和单会话用例。验证按侧栏顺序铺开，包含折叠工作树会话，排除其他工作区，不弹窗。"
      result: pass
    expect: 点击左上角快速分屏，一次展开当前工作区全部已打开会话，包括折叠工作树内的会话。不弹选择框，不创建新终端，不混入其他工作区。
  ac-2:
    proof:
      basis: 66af7db36015b1f5b1e793037d629abef0280463cd8ac04b59dbb622da7d4ee8
      method: "运行 quick-split.spec.ts 和 quick-split.test.ts。切换分屏密度和交换位置时左右栏及固定和浮动工具边界不变。还原后布局、分隔比例、焦点、阅读位置和草稿保留。验证增删会话时旧布局失效。"
      result: pass
    expect: 分屏仅在项目区内布局。进入、切换密度、拖动预览和退出时，左右栏位置与展开状态不变，工具仍可操作。再次点击恢复原布局、比例和焦点，保留草稿、阅读位置及工具内容。增删会话后旧布局失效。
  ac-3:
    proof:
      basis: 3ecbe3c2f576991e2ab3a2a2577ebd380d81faea3d03a70b58067354ee6d8b56
      method: "运行 quick-split.spec.ts、split-pane-heading.spec.ts 和 dictation.spec.ts，验证标题与侧栏交换、边缘分屏、2/4/6 格重排、240 像素项目区和 24 会话。实测深浅色、模拟听写。另验证轻量模式的图标、重排和还原。"
      result: pass
    expect: 分屏按钮和布局切换仅显示图标，落位预览沿用拖拽时的点阵与边界，不显示操作文字。按项目区宽度重排，窄窗可滚动，轻量模式可用。支持听写的平台在每个可编辑会话中保留麦克风，能预览、取消或将结果写入该会话。
---
# 快速分屏

点击左上角的四格图标，当前工作区所有已打开的会话按侧栏顺序直接分屏。再次点击回到原布局。只有一个会话时不显示入口。

分屏沿用拖动会话时的落位效果，始终使用现有项目区。保留左右侧栏与底栏，工具面板的固定、浮动、收起状态保持不变。根据会话数量和中间区域实际宽度自动排布，底栏的图标可以切换双屏、四格或六格，更多会话向下滚动查看。拖动窗格标题或侧栏会话到另一格中央时，双向箭头提示交换位置。交换后仍可一键还原。

每格显示实际会话和状态灯，保留原工作树归属。标题靠左，当前窗格以细描边标记。双屏在悬停或键盘聚焦标题栏时显示交换和单独查看。四格、六格保留浅底标题栏和单独查看按钮。紧凑输入栏直接使用会话的语音输入与发送控件，听写预览只占用当前输入栏。
