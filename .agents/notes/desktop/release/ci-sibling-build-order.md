---
{
  "schema": "harness-note/2",
  "id": "bfb406a2-8cd3-5384-ba90-18accf90ca0d",
  "kind": "decision",
  "lifecycle": "implemented",
  "created": "2026-09-19",
  "class": "process",
  "extensions": {
    "r6Organization": {
      "sourcePath": ".agents/notes/2026-09-19-agent-note-ci-builds-sibling-workspaces-in-dependency-order--bfb406a2.md",
      "sourceHash": "c94ef90fd1d1aa4ad40395d46f92f656a952daa1cff2dac4f738ea3a7d7c8772",
      "originalBodyHash": "e41b575d11ba608d3530e88f8327061553302f43a7d48c5007db0141f52a913e",
      "category": "formal",
      "reason": "Retains the source decision in implemented lifecycle; body documents CI builds sibling workspaces in dependency order. No age-based archival.",
      "edits": ["Removed redundant Agent Note title prefix","Removed lifecycle duplicated by frontmatter"],
      "baseline": {
        "revision": "d59d9a8808cf2e3a2f02520144d8371a20ebdf56",
        "path": ".agents/notes/implemented/process/2026-09-19-ci-sibling-build-order.md",
        "sourceHash": "c94ef90fd1d1aa4ad40395d46f92f656a952daa1cff2dac4f738ea3a7d7c8772",
        "originalBodyHash": "e41b575d11ba608d3530e88f8327061553302f43a7d48c5007db0141f52a913e"
      }
    }
  },
  "updated": "2026-12-12T05:32:43.864Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/d4273f8b-c741-466c-a459-e4e1616a1970"
}
---
# 桌面构建使用固定的 Agent 引擎包

## Problem

早期 CI 从相邻源码构建引擎，空目录中消费者可能早于依赖输出类型声明。开发机已有构建产物时容易掩盖这种顺序依赖。

## Decision

桌面工程在 [package.json](../../../../package.json) 中引用 vendor/janus-agent 的固定归档。[预打包脚本](../../../../scripts/prepare-package.mjs)调用[完整性校验](../../../../scripts/verify-engine-packages.mjs)，核对依赖集合、归档及安装内容。完整验证还按[工作流](../../../../.github/workflows/verify.yml)检出指定版本的 WorkFlowX。

## Alternatives considered

按依赖层次构建相邻源码可解决早期类型缺失，但每次桌面构建都要准备另一套引擎构建环境。直接使用开发机已有输出则无法复现输入。

## Consequences

更新引擎需要同时核对[归档清单](../../../../vendor/janus-agent/manifest.json)、依赖声明和锁文件。仅修改相邻仓库源码不会改变桌面加载的引擎。若重新采用源码构建，需要重新验证依赖层次和干净环境。
