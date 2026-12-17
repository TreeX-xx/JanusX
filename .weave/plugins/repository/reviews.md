---
id: plugins-repository-reviews
role: requirement
state: draft
progress:
  stage: active
  summary: 已接入 GitHub 和 GitLab 的议题、合并请求与检查，仍需打通不同托管环境的协作流程。
sources:
  - path: .weave/blueprint/documents/assets/requirements-373a503e.md
    at: 托管仓库协作 · 旧版勾选 0/5
    sha256: 67e07e25c4014c1eb30cfe7b739adf663c84a4059da9641ad902bb9187339e34
inputs:
  - src/main/hosted/github.ts
  - src/main/hosted/gitlab.ts
  - src/main/ipc/hosted-handlers.ts
  - tests/unit/hosted-handlers.test.ts
checks:
  ac-1:
    expect: Hosted providers remain in the main process。UI capability differences are explicit.
  ac-2:
    expect: A shared composer can create worktrees from GitHub Issues/PRs and GitLab Issues/MRs with the correct provider, issue/review and push-target metadata.
  ac-3:
    expect: GitHub.com and GitLab.com browse/check/comment/merge workflows use the user's gh/glab authorization, with installation, authorization and network errors shown at the entry point.
  ac-4:
    expect: Unsupported operations are hidden or explained using provider capabilities and project permissions。a green check is not treated as merge authorization.
  ac-5:
    expect: Missing hosting credentials do not block local Git/worktree operations。the hosting settings page and self-managed instance configuration are absent.
---
# 托管仓库协作

从议题和评审进入相应项目或工作树。用户应能阅读讨论、查看文件差异、编辑草稿，并在明确选择目标后执行写操作。
