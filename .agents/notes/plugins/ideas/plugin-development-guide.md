---
{
  "schema": "harness-note/2",
  "id": "2fc38ba4-f5ce-4b62-8b4e-7e8dedb38d7f",
  "kind": "idea",
  "lifecycle": "draft",
  "created": "2026-12-12",
  "updated": "2026-12-12T16:57:40.180Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/922468ab-c0ff-48ba-bade-81041368ef9d"
}
---

# 插件开发脚手架与版本匹配的 SDK 手册

## Intent

让开发者和编程 Agent 在仓库外也能找到与工程实际依赖匹配的手册、示例、权限说明和兼容信息。复用[现有 SDK](../../../../packages/plugin-sdk/README.md)、[脚手架与静态检查](../../../../packages/plugin-sdk/tools/cli.mjs)以及[插件契约](../plugin-contract-v1.md)。

## 开发流程

建议让新工程生成简短的 AGENTS.md 索引，引导查阅项目中安装的 SDK 手册、构建命令和检查步骤。已有手写说明保留原样，更新时展示差异。

考虑增加 `janusx-plugin docs --json`，分别返回已安装 SDK 的版本和文档位置、插件声明的 API 范围与所需能力、可查询到的宿主支持信息。宿主未启动或无法查询时标为未知，离线仍可看本地手册。列出不兼容项和可选调整，继续由宿主校验安装、权限和运行时隔离。静态检查成功只代表交付文件符合检查范围。参考 [Open Vetta 插件开发流程](https://github.com/openvetta/open-vetta/blob/9a3a628400600086ce25e1090dbfc3f1fc9db6fe/docs/adr/0167-plugin-development-without-workbench.md)。

## 候选验证

在仓库外用不同 SDK 版本各创建一个工程，分别解析到自己的手册。核对旧宿主、宿主离线、缺少依赖和自定义 AGENTS.md 时的提示，确保不覆盖用户文件。

## Open questions

现有宿主能只读提供哪些兼容信息？哪些手册内容可以从公开类型和清单生成，哪些需要人工维护示例？
