---
{
  "schema": "harness-note/2",
  "id": "41300ef4-229c-4b49-9f52-1efab7c12209",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-12-12",
  "updated": "2026-12-12T18:38:22.052Z",
  "moduleState": "implemented",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/922468ab-c0ff-48ba-bade-81041368ef9d",
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"plugins/design/manifest.json","role":"entry"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/design/preview.ts","role":"implementation"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/design/library.ts","role":"implementation"}
  ]
}
---

# 设计画布与实时预览

## Responsibility

让用户在工作台中预览本地组件、HTML 和项目页面，将选中元素引用到当前会话，或在独立画布上继续设计。

## Design

[设计插件](../../../../plugins/design/manifest.json)声明工作区视图、模块转换和设计库方法。[宿主预览](../../../../src/main/design/preview.ts)按实际工作树解析内容。相同组件可共用预览服务，最近预览、选择和会话交互各自保存。切换到设计模式后用户可以选取元素，再主动加入会话草稿。

[设计库](../../../../src/main/design/library.ts)登记跨会话条目，移除登记保留源文件。独立画布可以脱离已有工程创建。[实时预览需求](requirements/design-plugin-live-preview.md)区分现有能力和[风格库构想](ideas/design-style-catalog.md)。

本机受管 Agent 可通过[设计客户端](../../../../scripts/design-preview.mjs)查找当前工作树的设计、候选文件和运行服务，打开预览，或按用户要求将指定来源保存到设计库。[画布接口](../../../../src/main/design/canvas.ts)支持查看当前目标和渲染状态、读取用户选区、切换视口、截取和对比画面、导出 PNG、静态 HTML 或单页 PDF。用户可从设计标题切换关联页面，在预览工具栏查看和对比版本，或选中元素直接提出改稿要求。对话模式将要求和选区排入当前会话，终端模式只粘贴草稿。Agent 可通过元素编号操作页面、查询源码与设计变量，后台渲染本地设计、生成检查报告或交付源码包。[命令与权限范围](requirements/design-plugin-live-preview.md#agent-从会话中打开设计)
