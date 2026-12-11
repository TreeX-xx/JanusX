---
{
  "schema": "harness-note/2",
  "id": "b653bb34-279f-45db-92d1-313d1c6bcdf5",
  "kind": "module",
  "lifecycle": "accepted",
  "created": "2026-09-26",
  "class": "architecture",
  "tags": ["remote","hosted"],
  "relations": [
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/636764b9-0105-4944-91f7-72fcbd3c4869"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/bda5aa81-dc65-4408-9544-60fdfdf8c836"}
  ],
  "parent": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/b2e7f160-2d77-4cc4-8828-b9cf3e5d931a",
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"src/main/remote/mobile-host.ts","role":"entry"},
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/companion/gateway.ts",
      "symbol": "CompanionGateway",
      "role": "entry"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/hosted/github.ts",
      "symbol": "detectProvider",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/main/hosted/gitlab.ts",
      "symbol": "GitlabProvider",
      "role": "implementation"
    }
  ],
  "updated": "2026-12-11T16:56:19.400Z",
  "moduleState": "partial"
}
---

# 远程控制与托管协作

## Responsibility

远程终端在开发电脑上执行。Android 客户端配对后操作该设备获准使用的终端，飞书入站请求经过会话网关。GitHub 与 GitLab 的托管协作走本机 CLI 和仓库适配器。

## Design

桌面启用手机远控后选择工作区并生成限时邀请。Android 扫码，宿主批准设备，双方通过信令交换 SDP 与 ICE，在有序 WebRTC DataChannel 上传送终端操作和输出。断开连接保留电脑上的进程，重连按身份与序号恢复，重试创建用请求身份去重。LAN 限定构建拒绝公网信令和 STUN 配置，开发构建可用于跨网验证。[Android 配对握手](android-pairing-handshake.md)记录版本、设备和网络验收范围，[移动终端需求](requirements/android-remote-terminal.md)保留完整 AC。

公网信令的部署账户承担连接协商用量。按配对建立房间、休眠计费及业务回退的成本见[Open Vetta 的连接架构与中继成本](open-vetta-relay.md)。

通用设置与工作区标题栏可打开同一个配对面板。扫码、审批和连接管理各有对应的首屏操作。[桌面手机远程面板](ideas/mobile-remote-panel.md)

Android 工作台以「设备」页引导扫码或粘贴配对信息，获批后进入该工作区的会话列表。终端详情支持真实输入、输出回放、字号与按键操作。[Android 工作台](../../../apps/android-lab/terminal/Workbench.tsx)

iPhone 预览以「会话」为已连接首页。「设备」负责配对、授权与连接状态。会话标题旁可以切换工作区或新建会话，对话内的侧栏支持跳到其他会话或本会话的消息。

会话页列出当前工作区仍打开的终端，每行显示会话名称、终端类型与运行状态。空闲终端保留在列表中，关闭的终端从列表移除。会话内按阶段更新执行进度，正文首段立即可见。[手机会话的执行进度与流式输出](mobile-conversation-updates.md)

[会话网关](remote-control.md)为飞书入口核验调用者、终端绑定和动作令牌。账号式 LAN 控制与早期浏览器试验的限制分别见[历史 LAN 方案](tob-lan-remote.md)和[连接试验](connection-lab.md)。[团队身份](tob-identity.md)、[团队同步](tob-transport.md)和[无账号协作](ideas/account-free-team-collaboration.md)涉及独立的成员与共享数据设计。

飞书作为可选官方插件独立打包。首次扫码可选择只收通知，或同时在私聊里输入、审批和停止任务。桌面启停与旧配置已通过隔离测试，真实飞书租户仍待联调。连接流程和验收范围见[飞书扫码连接与会话控制](requirements/feishu-session-control.md)。

[GitHub](hosted-github-reviews.md) 和 [GitLab](gitlab-provider-reviews.md) 适配器通过 gh、glab 处理对应平台的仓库协作。[仓库侧栏](../workbench/ideas/repository-sidebar.md)维护列表、详情与操作入口。

## Acceptance criteria

以下保留 2026-09-26 文档组织验收；数量是历史快照，勾选不证明团队路线全部交付。

- [x] AC-1: 本域 10 篇直接子全部携带有效 parent。
- [ ] AC-2: gateway 与 launch 上下篇关系保留，不合并草案与落地。
