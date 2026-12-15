---
{
  "schema": "harness-note/2",
  "id": "bd06538e-063f-4de8-a3da-11b0dccd41d5",
  "kind": "idea",
  "lifecycle": "draft",
  "created": "2026-10-14",
  "updated": "2026-12-12T05:36:03.202Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/1967a4a6-263d-4993-8bb0-80994e05ef9a",
  "relations": [
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/96a2f5cd-166e-4982-a444-7640858f0a5f"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/80e8b427-d263-42f4-b7cd-8313548c9e2a"}
  ]
}
---

# CPA 接入与外部服务隔离

## CPA 官方插件

[CPA 官方插件](../../../../plugins/cpa/README.md)支持本地托管和外部实例。应用启动本身不启动托管进程。打开管理页、保存启用的托管配置或显式启动可拉起服务。关闭页面释放浏览视图，停止、停用或卸载插件和退出应用才停止自有实例。

## 历史内置集成设计与证据

旧版宿主曾管理进程、代理和登录分区。首次启用插件时按迁移规则复制历史设置与组件，保留原始文件。显式重置插件数据后不再自动导入。

## Intent

用户可以管理 CPA 账户和配额，插件不导入外部 CLI 账户，也不修改 JanusX 模型凭据。独立的管理网页不暴露宿主预加载接口。

## Figma direction

[Figma 插件](../../../../plugins/figma/manifest.json)负责项目设计关联、画框读取和上下文交接，授权与 CPA 独立。

## Plugin format and import direction

[插件平台](../module.md)核对签名、兼容性和原生能力。应用级入口与工作区访问分别声明。

## Reference and limits

外部实例由使用者管理，停止托管服务不能影响已有进程。端口冲突时返回错误。

## Open questions

供应商 OAuth、配额显示和多平台进程行为按各自实物验证。独立开发命令与依赖见[插件说明](../../../../plugins/cpa/README.md)。
