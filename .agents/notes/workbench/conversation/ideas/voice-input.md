---
{
  "schema": "harness-note/2",
  "id": "02e14729-e567-4a31-9eb9-42360c277d18",
  "kind": "idea",
  "lifecycle": "draft",
  "created": "2026-12-16",
  "updated": "2026-12-16T17:08:35.234Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/6ed59dc7-d4eb-4a6a-a46c-b08f2c086614"
}
---

# 会话草稿语音输入

## Intent

在宿主输入区提供麦克风按钮和快捷键。录音时显示声波与时长，支持取消。确认后将转写文字插入原会话的草稿选区，保留附件、引用和后续编辑，由用户确认发送。切换会话、权限被拒、取消和转写失败都不能覆盖其他草稿。优先验证中英文混合、项目名和编程术语识别。

本轮仅记录。现有模型适配器未启用转写。后续由宿主管理录音和平台权限，保持插件麦克风隔离。macOS 打包需配置麦克风用途说明。

## Open questions

### Codex CLI 能否复用 ChatGPT 登录，只把语音写入草稿？

2026-12-16 在本机核对了 Codex CLI 0.177.4。当前通过 ChatGPT 登录，`in_app_dictation` 和 `in_app_voice` 均已启用。对比 `codex app-server generate-ts` 默认输出与加上 `--experimental` 的输出，只有实验协议提供 `thread/realtime/start`、`appendAudio`、`stop` 和转写事件。启用 `experimentalApi` 后实际调用 `thread/realtime/listVoices` 成功，V3 返回 26 个声音选项。本次未开启麦克风、上传音频或建立实时语音会话。声音列表可读不能证明账号有实时语音权限或已包含相关费用。

[该版本协议](https://github.com/openai/codex/blob/rust-v0.177.4/codex-rs/app-server-protocol/src/protocol/common.rs)未见独立的纯听写方法。后续优先核对[官方 App Server](https://developers.openai.com/codex/app-server/) 是否新增听写接口。若仍需使用实时语音，先在隔离测试会话中验证以下问题。

- 现有 ChatGPT 登录能否建立连接，是否需要额外密钥，额度和费用如何计算？
- 能否只接收用户的转写结果，确保说话、停止、取消和断线均不会自动发送消息、触发回复或启动任务？重点核对 `clientManagedHandoffs` 的实际行为，仅选择文本输出不足以保证纯听写。
- 中文夹杂英文、项目名和编程术语时，识别率与延迟能否满足草稿输入需求？

若无法保证由用户手动发送，实时语音对话应单独评估。草稿输入可改用[独立转写 API](https://developers.openai.com/api/docs/guides/speech-to-text) 或本地模型。

### 其他引擎与隐私

比较云端转写与本地模型的延时、识别率、安装体积和成本。明确上传前的告知、选择与音频保留规则，再确定首发引擎。实时听写、项目词典与可选的口语整理可单独验证。
