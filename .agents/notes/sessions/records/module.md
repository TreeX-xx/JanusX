---
{
  "schema": "harness-note/2",
  "id": "0cb931e1-e33c-4e38-a9d9-9d652796d935",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-10-08",
  "updated": "2026-12-15T16:46:16.124Z",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/dc1aca7c-408f-406d-add4-ba78d556b662",
  "moduleState": "implemented",
  "codeRefs": [
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/sessions/transcript-snapshot.ts",
      "role": "implementation"
    },
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/sessions/session-registry.ts","role":"entry"},
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/sessions/external-session-scanner.ts",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/sessions/transcript-reader.ts",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/sessions/session-recovery.ts",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/components/SessionPanel.tsx",
      "role": "implementation"
    }
  ]
}
---

# 会话记录与原生恢复

## Responsibility

将本机与远端引擎历史映射为可搜索的会话列表，按需读取回合正文。登记、发现、查看和原生恢复分别检查能力。

## Design

[注册表](../../../../src/main/sessions/session-registry.ts)维护会话和终端绑定。[外部扫描](external-session-backfill.md)发现由 CLI 直接创建的历史，[转录内核](session-content-truth-kernel.md)解析回合和提供方身份。Hook 信号用于活动状态，原生转录提供正文。[会话历史](session-card-surface.md)按范围列出会话，选择一行即可[阅读对话](session-windowed-reading.md)。历史页通过单独的按钮回到终端。侧栏的最近会话仍可直接切换到已绑定的终端。

历史和用量共用[数据位置](../../terminal/usage/requirements/usage-telemetry-single-source.md#历史数据位置)。添加来源不会改变 CLI 的写入目录。关闭扫描来源后，已导入记录仍保留，读取详情和续接各自检查原路径。

[恢复检查](../../../../src/main/sessions/session-recovery.ts)核对工作目录、原生身份和存储。Claude、Codex、OpenCode 和 Agy 可按能力恢复原生历史。Pi 导入记录可显式按文件恢复，普通 Pi 和 DSH 走任务交接。冲突或缺失的历史不能由同目录下较新的会话替代。详见[恢复与交接](session-resume-detail.md)。
