---
{
  "schema": "harness-note/2",
  "id": "8102df60-db07-44d7-b22c-eea02059a8fd",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-12-12",
  "updated": "2026-12-12T05:29:28.721Z",
  "moduleState": "partial",
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/b653bb34-279f-45db-92d1-313d1c6bcdf5",
  "codeRefs": [
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/components/MobileRemoteControl.tsx",
      "role": "entry"
    },
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/remote/mobile-host.ts","role":"implementation"},
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/remote/mobile-session.ts","role":"implementation"},
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "apps/android-lab/terminal/Workbench.tsx",
      "role": "implementation"
    }
  ]
}
---

# 移动工作台与设备配对

## Responsibility

电脑持有工作区、终端进程和授权。Android 工作台负责扫码或粘贴配对信息，展示获准工作区中的会话并接收输入。

## Design

[桌面配对面板](../../../../src/renderer/src/components/MobileRemoteControl.tsx)生成限时邀请，用户批准设备后，[移动宿主](../../../../src/main/remote/mobile-host.ts)和[会话协议](../../../../src/main/remote/mobile-session.ts)校验终端范围。信令协商连接，WebRTC DataChannel 传递输入和输出。断线保留电脑上的进程，重连按会话身份与序号补齐输出。

[Android 工作台](../../../../apps/android-lab/terminal/Workbench.tsx)连接设备页、会话列表和终端详情。连接限制、实机覆盖和未测场景见[配对握手](android-pairing-handshake.md)与[终端需求](requirements/android-remote-terminal.md)。
