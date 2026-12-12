---
{
  "schema": "harness-note/2",
  "id": "fa782ac7-1a68-4599-8208-505ca745e38c",
  "kind": "idea",
  "lifecycle": "draft",
  "created": "2026-12-12",
  "updated": "2026-12-12T18:38:22.052Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/41300ef4-229c-4b49-9f52-1efab7c12209"
}
---

# 设计稿的独立版本历史与可撤销恢复

## Intent

设计稿可独立于 Git 保存、查看和恢复版本。已实现的轮次记录、只读对比和重新关联规则见[实时预览需求](../requirements/design-plugin-live-preview.md#画板验收与交付)。

## 版本与恢复

独立设计和专用设计目录支持恢复。共享项目入口可查看差异或另存。用户打开历史版本时，后台从快照渲染一张静态图，当前预览仍保持挂载。外部文件发生变化时先停止恢复，用户可以保存新版本后重试。参考 [Open Vetta 的设计历史](https://github.com/openvetta/open-vetta/blob/9a3a628400600086ce25e1090dbfc3f1fc9db6fe/docs/adr/0069-vetd-design-history-as-in-bundle-git-repository.md)。

## 候选验证

编辑中途停止，试看旧版后退出，保留未完成的修改。恢复旧版后能再找回恢复前的内容。移动设计目录重新登记后仍能识别历史。恢复时发现外部写入应停止并提示。

## Open questions

分享设计时是否允许用户选择连同历史导出？跨卷复制会改变文件夹身份，如何让用户明确选择要保留的历史？
