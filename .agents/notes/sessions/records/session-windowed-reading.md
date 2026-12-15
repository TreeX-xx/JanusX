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
  "updated": "2026-12-15T16:46:16.124Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/0cb931e1-e33c-4e38-a9d9-9d652796d935"
}
---

# 会话预览与分段阅读

## Problem

会话管理同时承载对话阅读和文件还原，使详情窗需要维护检查点列表、逐点文件记录、diff、裁剪提示、冲突和恢复状态。用户已要求移除会话管理中与还原点相关的功能，保留会话阅读与续接。

## Decision

[历史列表](session-card-surface.md)和侧栏的最近会话共用[阅读区](../../../../src/renderer/src/components/RecentSessionReader.tsx)。历史列表选中正在运行的记录也可直接阅读。最近会话仍优先打开现有终端。查看最近一轮时优先读取账本中已有的内容。只读页面中的续接都需要单独触发。

会话账本与提供方转录并行读取，阅读区先显示已返回的内容。切换会话时忽略上条记录的迟到响应。摘要最多 500 字符，首问可在更多操作中复制。问题使用工作台对话气泡，回答显示引擎身份并复用对话 Markdown，支持表格、代码和文件链接。Codex 原始转录中带 commentary 标记的独立浏览完成事件显示标题。最近会话的悬停预览见[工作区侧栏浮层](../../workbench/workspace-row-actions-menu.md)。

[轮次导航](../../../../src/renderer/src/components/ConversationNavigation.tsx)在右侧显示刻度，悬停或聚焦可预览提问。展开目录可按编号和提问查找，截断转录仍按真实轮次编号。刻度跟随手动滚动，方向键逐轮移动，Home 和 End 到首尾。单轮省略导航。正文超过二十轮时按视口挂载，节省内存模式的阈值为六轮。空记录优先显示可用摘要或首问，完全没有正文时显示空状态和可用操作。

[阅读位置](../../../../src/renderer/src/components/SessionTurnHistory.tsx)只在当前窗口保留最近 50 条离开末尾的会话坐标，不保存正文。账本回合按 ID 恢复，截断转录按实际轮号恢复，同时保留相对视口的纵向偏移。首次阅读定位到最新回复，手动上翻和跳转轮次停止跟随。回到底部或点击「回到最新」重新跟随。异步排版引起的高度变化不会中断跟随。

文件型转录缓存最多四个对话投影，每个最多一百万个 UTF-16 代码单元。读取前后检查文件版本，Codex 分页同时校验前置文件和读取边界。文件变更后重新解析。OpenCode 数据库和 Janus 单文件历史沿用各自的读取方式。会话阅读只依赖对话账本与转录，终端和知识模块继续独立使用底层快照服务。

## Alternatives considered

只隐藏恢复按钮仍会保留文件、diff 与检查点请求，无法完成会话管理的功能收缩。彻底删除底层快照服务会同时影响终端和知识证据，超出本次界面范围。选择从会话界面删除完整调用链，服务独立保留。

## Consequences

会话阅读不再等待快照数据，详情窗只维护对话相关状态。仅存在于旧检查点中的 prompt 不再作为显示回退；已保存的回合 prompt 和转录不受影响。如需全局下线快照，应另行梳理终端、知识来源和历史数据策略。

验证：`npm run typecheck`、`npm run build:app`、组件 eslint、`npm run i18n:check` 和 `npm run check:notes` 均通过；Note 校验保留 17 项已有外部链接诊断。七个相关单测文件共 80/80 通过，覆盖转录合并、续接参数、原生恢复、会话注册、外部扫描、工作树状态与主题。`npx playwright test tests/e2e/desktop-session-continue.spec.ts --project=desktop --workers=1` 在设置 `NO_PROXY=localhost,127.0.0.1,::1`、`JANUS_E2E_PORT=41739` 后 2/2 通过，覆盖交接与三个引擎续接，且检查卡片、详情窗无还原点文案及恢复按钮。使用模拟 CLI，不代表真实账户调用验证。严格未使用检查仍被其他路径的四项 TS6133 阻挡：TerminalArea 的 QuickNote、TerminalManagerPanel 的 useEffect/load、workspace store 的 getBrowserPaneContent；SessionPanel 无报错。

2026-12-10 的本地 Electron 对比使用同一份约 5 MB、50 轮的合成转录，连续五次从详情入口打开。点击到首条完整提供方回答可读的中位时间从 37.3 毫秒降至 13.3 毫秒，下一渲染帧从 38.9 毫秒降至 17.4 毫秒。旧版每次挂载 50 个回答，新版首次挂载 7 个，再次打开时挂载 5 个。文件内容稳定时，后四次主进程转录读取的中位时间从 5.70 毫秒降至 0.08 毫秒。专项浏览器用例覆盖截断历史的真实总数和轮次编号、跳转至未挂载轮次、回答配色、Escape 返回和焦点恢复。
