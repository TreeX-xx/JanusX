---
{
  "schema": "harness-note/2",
  "id": "df8b0559-42d4-4eb9-b573-828cdb137b9b",
  "kind": "requirement",
  "lifecycle": "archived",
  "created": "2026-09-18",
  "class": "feature",
  "extensions": {
    "r6Organization": {
      "sourcePath": ".agents/notes/2026-09-18-agent-note-cli--df8b0559.md",
      "sourceHash": "4c83b76ab24bc3d8cfa9e9c26fa5728dfb52bdddf936e0ec6e3937c26de158f2",
      "originalBodyHash": "709546b117abdb8aa2ab0a5748065079bce279466c29966dcbe8f2fd14ea6d08",
      "category": "formal",
      "reason": "Retains the source requirement in draft lifecycle; body documents 设置界面与外部终端及多 CLI 待办. No age-based archival.",
      "edits": ["Removed redundant Agent Note title prefix"],
      "baseline": {
        "revision": "d59d9a8808cf2e3a2f02520144d8371a20ebdf56",
        "path": ".agents/notes/proposed/feature/2026-09-18-settings-terminal-llm-todos.md",
        "sourceHash": "4c83b76ab24bc3d8cfa9e9c26fa5728dfb52bdddf936e0ec6e3937c26de158f2",
        "originalBodyHash": "709546b117abdb8aa2ab0a5748065079bce279466c29966dcbe8f2fd14ea6d08"
      }
    }
  },
  "updated": "2026-12-12T05:36:05.481Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/bdd26e4e-8207-4c1f-8ea3-21f450ee7570",
  "disposition": {"reason":"已取消的检查点与早期综合清单不再作为现行需求。仍有效的行为由各职责模块维护，原 AC 保留供追溯。"}
}
---

# 早期外部终端与设置整合需求

## Expected behavior

本清单曾同时追踪设置过渡、外部终端、OfficeCLI 和模型连接。现按功能分别维护，以下 AC 保留原始范围。

## Proposal

[设置布局](../../workbench/appearance/settings-layout.md)负责导航，[外部 CLI](../cli/module.md)负责安装与启动，[模型连接](../../agent/models/module.md)负责配置投影，[OfficeCLI](../../workbench/files/officecli-bundled.md)归文件工具。

## Alternatives considered

集中在设置页维护各引擎行为会把授权、进程和视图状态耦合。

## Acceptance criteria

- [ ] AC-1: 设置界面唤出与退出具备一致的过渡效果，Esc、遮罩点击与关闭按钮走同一关闭路径并归还焦点。
- [ ] AC-2: 输出 Office CLI 去留分析结论，明确保留收敛或移出二选一，并给出入口迁移方案。
- [ ] AC-3: 外部终端具备执行中状态、可读的失败输出与下一步操作，交互语言与内部终端一致。
- [ ] AC-4: LLM 多 CLI 管理跑通检测、画像切换、写回、备份与重读校验，二次激活可观察到前一次写入。

## Risks

不同引擎和平台的可用性要分别验证。

## Landing status (2026-09-18 reconcile, commit-evidence only)

原提交对照表已随职责拆分退出维护，历史条款不作为当前任务列表。
