---
{
  "schema": "harness-note/2",
  "id": "bd612cd8-0676-4c46-98ba-81d1dc008505",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-10-08",
  "updated": "2026-12-12T13:30:09.198Z",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/f12d99b4-c116-48dc-96d9-e3ac74ae41cd",
  "moduleState": "implemented",
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/notes/note-provider.ts","role":"entry"},
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "plugins/blueprint/src/ui/NoteReader.tsx",
      "role": "implementation"
    },
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/shared/note-wiki.ts","role":"implementation"}
  ]
}
---

# 原始 Note 与工程 Wiki

## Responsibility

从明确选择的 checkout 读取原文，解析模块、关系、代码引用和正文链接。索引可以从文件重建，完整 URI 标识文档，源哈希标识本次读取的版本。

## Design

[共享工作区服务](../../../../packages/note-tools/src/workspace.ts)连接宿主与底层读取器。蓝图通过[文档服务](../../../../plugins/blueprint/src/main/notes/service.ts)取得快照，按需读取正文。文件移动时保留 UUID，同一路径换成新 UUID 时按新文档处理。

相对链接从原文所在目录解析。结构归属使用 module 和 parent，显式关系保留类型和方向，反向引用从快照派生。跨仓 URI 需要相应仓库的检出上下文。

## Note 阅读面板

[节点详情](../../../../plugins/blueprint/src/ui/NoteReader.tsx)固定显示标题、类型、生命周期和审核入口，正文、关联笔记和代码落点共用同一篇原文。关联笔记包含模块的关联文档与接口。正文目录仍能定位到与面板标题相同的首个一级标题。Markdown 排版复用[共享 UI](../../../../packages/ui/src/MarkdownPreview.tsx)。

原文声明 codeRefs 时，[代码落点](../../../../plugins/blueprint/src/ui/CodeReferences.tsx)按原顺序展示文件名、目录、符号和用途。只有仓库匹配且快照中有对应路径的源哈希时才提供打开入口，交给宿主核对版本。单独切换到代码或关系页不会确认已读。[导航](../navigation/module.md)负责选中与返回，[已读记录](../navigation/note-updates-and-suggestion-navigation.md)跟随实际展示的版本。

## Verification

[文档校验](note-mechanical-checks.md)检查单篇格式和相对链接。全量校验还要核对最近父模块、历史身份、验收编号和章节锚点。迁移来源见[迁移 Task](tasks/migrate-notes-v2.md)与[归属规则](../module-responsibilities.md)。
