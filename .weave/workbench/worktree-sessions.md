---
id: workbench-worktree-sessions
role: requirement
state: confirmed
progress:
  stage: done
  summary: 已能扫描工作树中的多个会话，并按来源和会话身份区分记录。
rules:
  - workspace-worktrees-scope
sources:
  - path: .weave/blueprint/documents/assets/requirements-373a503e.md
    at: 识别工作树内的多个会话 · 旧版勾选 5/5
    sha256: 67e07e25c4014c1eb30cfe7b739adf663c84a4059da9641ad902bb9187339e34
inputs:
  - src/renderer/src/components/SidebarRecentSessions.tsx
  - src/renderer/src/lib/sidebar-session.ts
  - src/main/sessions/live-session-titles.ts
  - tests/unit/terminal-sidebar-visual.test.ts
  - tests/unit/live-session-titles.test.ts
  - tests/unit/external-session-sync.test.ts
  - tests/e2e/island-harness/sidebar.tsx
  - tests/e2e/sidebar-design.spec.ts
  - src/main/sessions/external-session-scanner.ts
  - tests/unit/external-session-scanner.test.ts
checks:
  ac-1:
    proof:
      basis: c33fef6729de98409a9a86aa35576ce790e7392fa6bf0cae5474fc2ecfb8620a
      method: "Playwright 运行 sidebar-design.spec.ts 的六会话用例。最近会话只列四条，工作树第 5 条显示首问“侧栏动画”，第 6 条收到标题后显示“安装包签名”。"
      result: pass
    expect: 同一工作树打开六个同类会话。第五、第六个会话也能显示对应任务名，即使它们没有进入最近四条。
  ac-2:
    proof:
      basis: 5981601e184b8c8586c95844eeffe8d9827b8745f5cc02e35b611bf86db5c344
      method: "sidebar-design.spec.ts 和 terminal-sidebar-visual.test.ts 验证首问、序号、提供方标题和自定义名称。用真实 Codex CLI 与本地模拟模型连续三次运行 desktop-codex-conversation.spec.ts 的预测用例，追问“继续”保留标题与首问。agent-session-registry.test.ts 验证切换线程清除旧标题。"
      result: pass
    expect: 无标题时展示可辨识的首问短语或带序号的引擎名。收到提供方标题时能更新临时标签，保留用户明确指定的名称。追问“继续”不改变任务标签，切换原生会话后不沿用旧标题。
  ac-3:
    expect: 同一工作树内可上下拖动会话，拖动或关闭后立即连续编号，新建追加到末尾。状态切换、获得焦点及折叠展开保留顺序。排序不改变终端身份、焦点、最近访问顺序或分屏布局。待审批、待回复和异常状态仍然可见。
  ac-4:
    expect: 悬停或键盘聚焦显示完整标题、可用的最近提问或对话片段、状态和活动时间。有可靠来源时可附最近涉及的文件。移开或按 Esc 关闭，不激活目标会话，不改变访问顺序、草稿或滚动位置。
  ac-5:
    proof:
      basis: fb244e102d38ad0f4297a14e24122cdea4caf674b378cee700ca16a1e9a6a22b
      method: "sidebar-design.spec.ts 折叠侧栏后触发窗口聚焦，刷新次数不增加。external-session-sync.test.ts 验证窗口隐藏时停止轮询，live-session-titles.test.ts 验证切换原生线程后丢弃迟到的旧标题。"
      result: pass
    expect: 折叠侧栏或窗口隐藏时不继续轮询，延迟返回的旧标题不串到其他会话。
---
# 识别工作树内的多个会话

在同一工作树有多条会话时显示可区分的名称和预览，选择后回到对应会话。

「最近会话」与工作树内的会话共用命名规则。普通会话优先显示用户指定的名称，其次取提供方标题或首问短语。缺少可用文本时显示引擎名。
