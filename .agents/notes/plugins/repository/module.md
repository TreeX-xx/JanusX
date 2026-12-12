---
{
  "schema": "harness-note/2",
  "id": "166dea15-1eda-4ba2-981b-ea3089f244d9",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-12-12",
  "updated": "2026-12-12T05:29:26.364Z",
  "moduleState": "implemented",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/922468ab-c0ff-48ba-bade-81041368ef9d",
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"plugins/repository/manifest.json","role":"entry"},
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/components/RepositoryPanel.tsx",
      "role": "implementation"
    },
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/hosted/repository.ts","role":"implementation"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/hosted/login.ts","role":"implementation"}
  ]
}
---

# GitHub 与 GitLab 仓库协作

## Responsibility

提供 Issue、PR 和 MR 的浏览、讨论与操作。仓库身份跟随所选工作区，登录交给用户本机的 gh 或 glab。

## Design

[仓库插件](../../../../plugins/repository/manifest.json)声明右侧视图和工具箱命令，宿主装配[仓库面板](../../../../src/renderer/src/components/RepositoryPanel.tsx)。面板可以跟随当前工作区，也可固定在指定项目。读取、草稿和写操作使用面板选定的仓库，切换左侧项目不会改变固定目标。

[仓库解析](../../../../src/main/hosted/repository.ts)和[授权流程](../../../../src/main/hosted/login.ts)由宿主提供。平台能力分别由 [GitHub](hosted-github-reviews.md) 和 [GitLab](gitlab-provider-reviews.md) 适配。提交图、暂存与本地修改见 [Git 工作台](../../workspace/git-workbench.md)。
