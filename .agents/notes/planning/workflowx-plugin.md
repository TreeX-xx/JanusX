---
{
  "schema": "harness-note/2",
  "id": "01c0836d-bd0f-46a3-8f8b-ae609b82dc34",
  "kind": "decision",
  "lifecycle": "accepted",
  "created": "2026-12-09",
  "updated": "2026-12-09T16:04:12Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/1aef97e6-77fe-4bae-af51-ff560a737282",
  "relations": [
    {
      "type": "related-to",
      "target": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/85162391-c49a-4d64-b5fa-75d915489d51"
    }
  ]
}
---

# WorkflowX 与首批配套插件的分发

## Problem

WorkflowX、SuperAgent 和蓝图需要在 JanusX 0.9.13 使用新的宿主能力。插件仓库可先提供给兼容宿主手动安装的签名包。0.9.12 的用户仍需从市场获取原来的兼容版本。

## Decision

本批包含 WorkflowX 0.1.0、SuperAgent 0.1.2 和蓝图 1.0.12，三者均支持 macOS Apple Silicon 和 Windows x64，声明的宿主范围为 `>=0.9.13 <1.0.0`。WorkflowX 锁定上游 MCP 1.1.0，提供工程规则、完整开发标准和项目 Note 读写。SuperAgent 提供 Worker 工作流开关，蓝图可独立维护 Note，并在设置里进入 WorkflowX 市场或管理页面。[上游发行](https://github.com/TreeX-xx/WorkFlowX/releases/tag/mcp-v1.1.0)

main 历史中的审核提交保存三个完整插件目录。发版清单固定该提交、含 0.9.13 宿主依赖的构建提交，以及每个安装包的文件内容摘要。当前稳定桌面仍可按原有插件源码构建。独立的构建作业核对插件源码树和上游附件，使用固定的依赖编译。签名作业在另一个 runner 上读取审核过的清单与产物，核对版本、发布者权限、目标宿主、下载地址、文件摘要和现有签名目录。维护者将正式签名包上传到插件仓库，再从公开地址验证。[构建输入](../../../plugins/catalog/package-candidates.json) · [签名工作流](../../../.github/workflows/package-plugin-candidates.yml)

## Alternatives considered

将新插件直接替换进 0.9.12 的构建目录，会让稳定宿主依赖尚未公开的插件接口。给三个安装包固定源码、依赖和内容摘要，可以提前发包，也能复现用户实际下载的版本。

## Consequences

候选包可以先作为插件仓库的预发布版本下载。正式桌面版到达兼容范围后，再更新签名市场目录。[官方插件发行说明](../../../docs/maintainers.md#官方插件独立发版)

### 已公开的插件包

三个预发布版本均已从公开地址匿名下载，正式宿主的校验器核对了生产签名、文件内容和宿主兼容范围。[生产签名](https://github.com/TreeX-xx/JanusX/actions/runs/48248825213) · [发版合并](https://github.com/TreeX-xx/JanusX/pull/18)

| 安装包 | 文件 SHA-256 |
| --- | --- |
| [official.workflowx-0.1.0.jxp](https://github.com/TreeX-xx/JanusX-Plugins/releases/tag/workflowx-v0.1.0) | `fa8d53d0d5416308791dc4a8f2ad05edce628b22cee18e31b41078c31830b810` |
| [official.superagent-0.1.2.jxp](https://github.com/TreeX-xx/JanusX-Plugins/releases/tag/superagent-v0.1.2) | `c3e8475255f5846a75012cd6652b42dba9b9ca62c010799dce2a8a66eacdde8e` |
| [official.blueprint-1.0.12.jxp](https://github.com/TreeX-xx/JanusX-Plugins/releases/tag/blueprint-v1.0.12) | `e9739f27ae83cdc14de7c57fe2400f34c513e51f3e487a58e007a9da4f89e915` |

验收时，签名市场目录序列为 `1796740585`。0.9.12 的用户可安装蓝图 1.0.11 和 SuperAgent 0.1.1。这三个新包可在兼容的 0.9.13 宿主中手动导入。

## WorkflowX 0.1.1 签名候选

外部终端设置采用公共设置布局，按 Codex 和 Claude Code 显示图标、注册状态、撤销及刷新操作。构建继续使用 MCP 1.1.0，兼容宿主从 0.9.13 起。候选在独立检出中构建，并以临时测试密钥完成打包和验签。正式签名使用[候选清单](../../../plugins/catalog/package-candidates.json)固定的源码、构建版本和内容摘要。
