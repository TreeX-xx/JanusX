---
{
  "schema": "harness-note/2",
  "id": "e968d1ae-593c-4a7e-b2a0-aba9fcb12f82",
  "kind": "decision",
  "lifecycle": "implemented",
  "created": "2026-09-22",
  "class": "feature",
  "relations": [
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/3e9ec8d6-9ccc-44ee-ba3f-c1b577d88b7b"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/e782007f-d07b-4f60-be32-63d1b22ec1f8"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/18fffeff-4922-423d-9f15-0e27f69048d2"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/36a4c7d5-fc0f-4436-9fc0-f925ef8fc4f7"}
  ],
  "extensions": {
    "r5Migration": {
      "sourceHash": "a12ae1c493684dcda245733b5873d3af12e9d519117bf7370111dd329f8e574d",
      "repairs": ["relations[0].reason","relations[1].reason","relations[2].reason","relations[3].reason"],
      "originalRelations": [
        {
          "type": "related-to",
          "target": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/3e9ec8d6-9ccc-44ee-ba3f-c1b577d88b7b",
          "reason": "Orca-aligned three-layer requirement lands here as its first renderer slice"
        },
        {
          "type": "related-to",
          "target": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/e782007f-d07b-4f60-be32-63d1b22ec1f8",
          "reason": "Unified inline timeline plus modal diff is the dock layout this slice retires"
        },
        {
          "type": "related-to",
          "target": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/18fffeff-4922-423d-9f15-0e27f69048d2",
          "reason": "Pull-mode transcript backfill supplies the external rows this slice presents read-only"
        },
        {
          "type": "related-to",
          "target": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/36a4c7d5-fc0f-4436-9fc0-f925ef8fc4f7",
          "reason": "Turn-owned prompt plus excerpt fields seed the preview and window prose"
        }
      ]
    },
    "r6Organization": {
      "sourcePath": ".agents/notes/2026-09-22-agent-note-windowed-session-reading-with-orca-aligned-preview-layers--e968d1ae.md",
      "sourceHash": "a852bfd5c8e806c1fc949e48514f86d82138792730c6be6ff88b72e769d3724b",
      "originalBodyHash": "2e905068650035aa8012b0d864ecab4cf09e053272712a881661fef79c948dce",
      "category": "formal",
      "reason": "Retains the source decision in implemented lifecycle; body documents Windowed session reading with orca-aligned preview layers. No age-based archival.",
      "edits": ["Removed redundant Agent Note title prefix"],
      "baseline": {
        "revision": "d59d9a8808cf2e3a2f02520144d8371a20ebdf56",
        "path": ".agents/notes/implemented/feature/2026-09-22-session-windowed-reading.md",
        "sourceHash": "a852bfd5c8e806c1fc949e48514f86d82138792730c6be6ff88b72e769d3724b",
        "originalBodyHash": "2e905068650035aa8012b0d864ecab4cf09e053272712a881661fef79c948dce"
      }
    }
  },
  "updated": "2026-12-15T15:20:55.669Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/0cb931e1-e33c-4e38-a9d9-9d652796d935"
}
---

# 会话预览与分段阅读

## Problem

会话管理同时承载对话阅读和文件还原，使详情窗需要维护检查点列表、逐点文件记录、diff、裁剪提示、冲突和恢复状态。用户已要求移除会话管理中与还原点相关的功能，保留会话阅读与续接。

## Decision

会话卡片显示引擎、状态、标题、最近内容、轮次和更新时间。展开后显示目录、分支、首条提示和最近两轮预览。卡片标题旁的「查看详情」可直接打开内部、外部或归档会话。

历史卡片的「查看详情」和侧栏的「最近会话」使用同一入口。记录绑定到仍打开的终端时，切换到该终端所在的工作区和工作树。其余记录打开只读阅读区，焦点移到会话标题。「会话信息」收纳更新时间、完整目录、复制操作及在新会话中继续的入口。续接由用户主动触发。

历史页可用宽度达到 820 像素时，左侧保留搜索、筛选和会话卡片，右侧显示当前会话。可直接切换记录，也可隐藏列表以便阅读宽表格和代码。空间不足时只显示阅读区，列表保留挂载。收起详情、点击标题栏返回箭头或按 Escape 都会回到列表，保留筛选、卡片展开状态和滚动位置。焦点回到最近查看的卡片。若筛选结果中已没有该卡片，焦点回到搜索框。

会话账本与提供方转录并行读取，阅读页先显示已返回的对话内容。展开卡片已经发起的账本读取可供阅读页复用。摘要上限 500 字符，标题和加粗文字继承正文色，行内代码沿用对话代码配色。展开预览中的回答最多显示两行。阅读页复用对话 Markdown，可阅读段落、表格、代码块和文件链接。对话输入刻度的预览使用炭灰色底与浅色正文。Codex 原始转录中带 commentary 标记的独立浏览完成事件显示标题。最近会话的悬停预览跟随当前主题，外观与定位见[工作区侧栏浮层](../../workbench/workspace-row-actions-menu.md)。

阅读页在左侧列出各轮的编号和问题摘要。窄窗收起摘要，保留可点击的编号。目录跟随手动滚动更新当前位置。键盘焦点在目录时，上下方向键切换轮次，Home 和 End 跳到首尾，Tab 进入正文。超过二十轮时虚拟列表按视口挂载正文，截断转录按实际轮次编号。仅有一轮或查看最近一轮时省去目录。没有轮次时优先显示已有摘要或首问。没有可读内容时显示对话气泡空状态，可恢复的会话在提示下提供续接入口。

文件型转录缓存最多四个对话投影，每个最多一百万个 UTF-16 代码单元。读取前后检查文件版本，Codex 分页同时校验前置文件和读取边界。文件变更后重新解析。OpenCode 数据库和 Janus 单文件历史沿用各自的读取方式。会话阅读只依赖对话账本与转录，终端和知识模块继续独立使用底层快照服务。

## Alternatives considered

只隐藏恢复按钮仍会保留文件、diff 与检查点请求，无法完成会话管理的功能收缩。彻底删除底层快照服务会同时影响终端和知识证据，超出本次界面范围。选择从会话界面删除完整调用链，服务独立保留。

## Consequences

会话阅读不再等待快照数据，详情窗只维护对话相关状态。仅存在于旧检查点中的 prompt 不再作为显示回退；已保存的回合 prompt 和转录不受影响。如需全局下线快照，应另行梳理终端、知识来源和历史数据策略。

验证：`npm run typecheck`、`npm run build:app`、组件 eslint、`npm run i18n:check` 和 `npm run check:notes` 均通过；Note 校验保留 17 项已有外部链接诊断。七个相关单测文件共 80/80 通过，覆盖转录合并、续接参数、原生恢复、会话注册、外部扫描、工作树状态与主题。`npx playwright test tests/e2e/desktop-session-continue.spec.ts --project=desktop --workers=1` 在设置 `NO_PROXY=localhost,127.0.0.1,::1`、`JANUS_E2E_PORT=41739` 后 2/2 通过，覆盖交接与三个引擎续接，且检查卡片、详情窗无还原点文案及恢复按钮。使用模拟 CLI，不代表真实账户调用验证。严格未使用检查仍被其他路径的四项 TS6133 阻挡：TerminalArea 的 QuickNote、TerminalManagerPanel 的 useEffect/load、workspace store 的 getBrowserPaneContent；SessionPanel 无报错。

2026-12-10 的本地 Electron 对比使用同一份约 5 MB、50 轮的合成转录，连续五次从详情入口打开。点击到首条完整提供方回答可读的中位时间从 37.3 毫秒降至 13.3 毫秒，下一渲染帧从 38.9 毫秒降至 17.4 毫秒。旧版每次挂载 50 个回答，新版首次挂载 7 个，再次打开时挂载 5 个。文件内容稳定时，后四次主进程转录读取的中位时间从 5.70 毫秒降至 0.08 毫秒。专项浏览器用例覆盖截断历史的真实总数和轮次编号、跳转至未挂载轮次、回答配色、Escape 返回和焦点恢复。
