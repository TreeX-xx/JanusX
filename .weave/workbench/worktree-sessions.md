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
  - src/main/sessions/external-session-scanner.ts
  - tests/unit/external-session-scanner.test.ts
checks:
  ac-1:
    expect: 同一工作树打开六个同类会话。第五、第六个会话也能显示对应任务名，即使它们没有进入最近四条。
  ac-2:
    expect: 无标题时展示可辨识的首问短语或带序号的引擎名。收到提供方标题时能更新临时标签，保留用户明确指定的名称。追问“继续”不改变任务标签，切换原生会话后不沿用旧标题。
  ac-3:
    expect: 同一工作树内可上下拖动会话，拖动或关闭后立即连续编号，新建追加到末尾。状态切换、获得焦点及折叠展开保留顺序。排序不改变终端身份、焦点、最近访问顺序或分屏布局。待审批、待回复和异常状态仍然可见。
  ac-4:
    expect: 悬停或键盘聚焦显示完整标题、可用的最近提问或对话片段、状态和活动时间。有可靠来源时可附最近涉及的文件。移开或按 Esc 关闭，不激活目标会话，不改变访问顺序、草稿或滚动位置。
  ac-5:
    expect: 折叠侧栏或窗口隐藏时不继续轮询，延迟返回的旧标题不串到其他会话。
---
# 识别工作树内的多个会话

在同一工作树有多条会话时显示可区分的名称和预览，选择后回到对应会话。
