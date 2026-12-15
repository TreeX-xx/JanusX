---
{
  "schema": "harness-note/2",
  "id": "8c8ee0b6-0fda-5410-ab7a-f4da4c78f861",
  "kind": "decision",
  "lifecycle": "archived",
  "created": "2026-09-23",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/e7c03317-8bb8-4d1d-a1b2-832be6c5a3c5",
  "class": "architecture",
  "extensions": {
    "r6Organization": {
      "sourcePath": ".agents/notes/2026-09-23-agent-note-composition-blueprint-planning-skeleton-evidence-assembly-v3--8c8ee0b6.md",
      "sourceHash": "80a1d42a4b38eee705f92500ff4168983324d16a79800c8bc2d781ea997f91b9",
      "originalBodyHash": "8b59d5d7dfdc4102b2746f1956053e805232c6530748e0c6551f8636e8dd934f",
      "category": "formal",
      "reason": "Retains the source decision in proposed lifecycle; body documents Composition blueprint — planning skeleton × evidence assembly (V3). No age-based archival.",
      "edits": [
        "Rebased Markdown destination: ./2026-09-23-architect-workspace-model.md -> ./2026-09-23-architect-workspace-model--41e93b25.md",
        "Rebased Markdown destination: ./2026-09-23-architect-workspace-model.md -> ./2026-09-23-architect-workspace-model--41e93b25.md",
        "Rebased Markdown destination: ./2026-09-23-architect-workspace-model.md -> ./2026-09-23-architect-workspace-model--41e93b25.md",
        "Rebased Markdown destination: ./2026-09-23-architect-workspace-model.md -> ./2026-09-23-architect-workspace-model--41e93b25.md",
        "Rebased Markdown destination: ./2026-09-23-blueprint-workspace-graph-v2.md -> ./2026-09-23-blueprint-workspace-graph-v2--8ebc6a9a.md",
        "Removed redundant Agent Note title prefix",
        "Removed lifecycle duplicated by frontmatter"
      ],
      "baseline": {
        "revision": "d59d9a8808cf2e3a2f02520144d8371a20ebdf56",
        "path": ".agents/notes/proposed/architecture/2026-09-23-blueprint-composition-v3.md",
        "sourceHash": "d4cf61810300ef576db035f42cb90941ef8e3dbc0ba9a71c687439a9da454162",
        "originalBodyHash": "d91b05022527487bdc4893ec1f7def4034fef7d6235fed58868519ee47898c35"
      }
    }
  },
  "updated": "2026-12-12T05:34:14.308Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/bc9c2ca8-e036-48ec-a35e-667d694460ca",
  "disposition": {"reason":"旧桌面执行、蓝图原型和第一版接入方案已由工作树内的官方插件与 harness-note/2 接替。保留历史设计理由和既有验收条款。"}
}
---
# 跨工作区组合蓝图的早期设想

Builds on [V2 workspace visualization](../navigation/blueprint-workspace-graph-v2.md) without changing it:
V2's single-workspace views become the evidence-view mode inside V3's switcher. Interactive prototype:
`design/blueprint-note-graph-composition.html` (v10, copy of the V2 prototype — original untouched).

> **修订（2026-09-23，superseded in part）**：§1 的 **L1 存储** 与 §2 的 `module` kind、§4 的骨架写路径
> 已被 [架构师工作区模型](./architect-workspace-model.md) 取代——骨架从 userData 的 GLOBAL
> JSON 改为**共享 git 仓库里的标准 harness note**，`module` kind 撤回（改用 `initiative` + `parent` 树），
> 跨库边由**接口声明装配**产出而非存储。本 note 的读时组合、stale 证据规则、可复用机制清单、
> UI 语言（§6）全部继续有效。以下原文保留以便对照，**实施时以架构师工作区模型为准**。

## Problem

规划文件与工程依据可能分布在多个仓库，汇总时需要保留每份证据的身份与来源。

## Goals / Non-goals

保持每份工程资产在所属仓库维护，视图不改变写入归属。

## Decision

旧提案考虑把规划骨架和其他工作区的证据放入同一张图。当前[工作区适配](module.md)只投影所选根，跨仓关系通过明确的 URI 保留。

## Reusable mechanisms inventory (do not lose)

可复用的部分是原始 Note 身份、显式关系、源哈希和独立工作区绑定。

## Implementation order

原实施顺序已由[单工作区接入](requirements/blueprint-empty-init.md)取代。

## Acceptance criteria

- [ ] One project panorama renders modules across ≥2 workspaces with bound/unbound states visible.
- [ ] Cross-workspace relation renders orange-dashed + legend; same-workspace relations unchanged.
- [ ] Evidence edit in a workspace marks bound nodes stale without breaking the skeleton; rebind converges.
- [ ] Removing a workspace degrades (not deletes) its nodes and relations.
- [ ] Chat reads route per workspace root within the ancestor-chain budget.
- [ ] All 9 reusable mechanisms above verified present in the V3 implementation.
- [ ] V2 evidence views keep working unchanged inside the V3 switcher.

## Alternatives considered

自动发现其他仓库可以增加覆盖面，但无法自行决定要使用哪个 checkout，也不能据此取得访问权限。

## Consequences

历史 AC 仅描述原型。当前实现不因外部仓库未绑定而拒绝展示本地 Note。

## Open questions (for later refinement)

若重新考虑组合视图，需要先解决多 checkout 选择和来源失效处理。
