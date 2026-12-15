---
{
  "schema": "harness-note/2",
  "id": "1de4e921-8384-47f7-821a-6cd54bb1f9f4",
  "kind": "note",
  "lifecycle": "draft",
  "created": "2026-11-29",
  "updated": "2026-12-12T05:24:58.733Z",
  "class": "architecture",
  "tags": ["remote","webrtc","cloudflare"],
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/8102df60-db07-44d7-b22c-eea02059a8fd",
  "relations": [
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/86b5c53a-1895-442c-9e83-4a5bc52f4d2a"}
  ]
}
---

# Open Vetta 的连接架构与中继成本

Open Vetta 桌面端在提交 `b542bf7` 中将默认中继设为 `wss://relay.flowerwine.dpdns.org`，注明由项目自建。Worker 的部署配置绑定同一域名。采用默认地址时，Cloudflare 将用量计入服务运营方的账户。用户或企业改用自己的部署后，由自己的账户承担。两种情况下，手机流量和电脑宽带均按各自的网络套餐结算。公开配置能确认默认服务的归属，项目的实际月账单取决于其套餐和用量。[桌面默认值](https://github.com/openvetta/open-vetta/blob/b542bf76cf947d4a4598a6a774b78069401a5128/apps/desktop/src/main/main.ts#L194-L196) · [Worker 部署配置](https://github.com/openvetta/open-vetta/blob/b542bf76cf947d4a4598a6a774b78069401a5128/apps/remote-relay/wrangler.jsonc) · [账户计费](https://developers.cloudflare.com/workers/platform/pricing/)

## 哪些数据经过云端

手机先尝试电脑的局域网 WebSocket。启用外网访问后，电脑会主动连出到中继，手机在外网也能连入同一配对房间。Worker 按路由和配对 ID 找到负责的 Durable Object，由该对象持有两端的 WebSocket 并把消息交给对端。即使手机正在用局域网，电脑也可能保留一条空闲的云连接。关闭外网访问后，局域网会话可以独立工作。[连接管理](https://github.com/openvetta/open-vetta/blob/b542bf76cf947d4a4598a6a774b78069401a5128/apps/desktop/src/main/remote-control/desktop-remote-access-manager.ts#L656-L719) · [中继入口](https://github.com/openvetta/open-vetta/blob/b542bf76cf947d4a4598a6a774b78069401a5128/apps/remote-relay/src/index.ts#L38-L89)

| 对象或链路 | 承载的数据 | 何时产生用量 |
| --- | --- | --- |
| `RemoteInviteBox` | 用连接码和密码加密的配对邀请 | 按码配对时写入和读取，使用、作废或到期后清理。 |
| `RemotePairRoom` | 设备握手和在线状态，以及回退到中继时的加密 Agent 请求、回复和事件 | 建连和重连会访问房间。会话走中继期间，交互越频繁，处理的消息越多。 |
| `RemoteDesktopRoom` | WebRTC 双方交换的 SDP 和 ICE 候选地址 | 建立或重新协商直连时转发信令。 |
| 手机与电脑的 WebRTC 直连 | 屏幕视频、键鼠输入，也可承载 Agent 会话 | 数据占用两端网络。当前仅配置 STUN 来发现可用地址，没有 TURN 视频转发。直连失败时，Agent 会话仍可回退到中继，远程桌面不可用。 |

例如，按平均 2 Mbit/s 看一小时屏幕，电脑上传、手机接收的视频各约 0.9 GB（十进制，不含协议开销）。直连成功时，这 0.9 GB 不经过 Cloudflare；建连信令和中继重连仍按实际使用计量。[中继职责](https://github.com/openvetta/open-vetta/blob/b542bf76cf947d4a4598a6a774b78069401a5128/apps/remote-relay/README.md#routes) · [直连与回退设计](https://github.com/openvetta/open-vetta/blob/b542bf76cf947d4a4598a6a774b78069401a5128/docs/adr/0135-webrtc-control-data-channel-with-bootstrap-fallback.md) · [ICE 配置](https://github.com/openvetta/open-vetta/blob/b542bf76cf947d4a4598a6a774b78069401a5128/packages/remote-desktop/src/peer-types.ts#L15-L25)

## 长连接如何计费

按 2026-11-29 核对的 Cloudflare 公开价格，Worker 入口按请求和 CPU 用量计量，一次 WebSocket 升级算一次入口请求。Durable Objects 另计请求、活跃时长和存储。可计费的入站 WebSocket 消息按 20 条折算 1 次 DO 请求，出站消息不单独收请求费。Workers 标准价格也不另收出站带宽费。免费计划有每日限额，超出某项额度时该类操作会失败。付费计划按账户每月最低 5 美元起，包含一定用量。[Workers 价格](https://developers.cloudflare.com/workers/platform/pricing/) · [Durable Objects 价格与 WebSocket 计量](https://developers.cloudflare.com/durable-objects/platform/pricing/#compute-billing)

Open Vetta 在房间中用 `acceptWebSocket` 保留套接字，并用 `setWebSocketAutoResponse` 让运行时直接回复保活消息。符合休眠条件的房间在空闲期间不计活跃时长。因此估算月成本要看**建连和重连次数、实际回退到中继的消息量、各房间的活跃时长及存储操作**。仅凭配对设备数或在线小时数推不出账单。[房间的保活与休眠实现](https://github.com/openvetta/open-vetta/blob/b542bf76cf947d4a4598a6a774b78069401a5128/apps/remote-relay/src/remote-pair-room.ts#L42-L96) · [休眠计费规则](https://developers.cloudflare.com/durable-objects/platform/pricing/#compute-billing)

## JanusX 的公网信令

JanusX 的跨网开发方案已有同类基础设施。Pages 入口通过服务绑定转交给信令 Worker，现有 Worker 使用一个有连接上限的协调对象，按邀请匹配两端，交换 SDP 和 ICE 候选。预置入口的部署账户承担信令用量，自建入口的运营者承担自己的用量。按现有远程终端需求，终端输入和输出只走 WebRTC DataChannel。若将来采用 Open Vetta 的会话中继回退，部署方就会额外承担持续转发终端消息的用量，这需要单独的产品决定。[JanusX 信令 Worker](../../../../scripts/remote-lab/cloudflare/worker.ts) · [Pages 服务绑定](../../../../scripts/remote-lab/cloudflare/pages/wrangler.jsonc) · [远程终端需求](requirements/android-remote-terminal.md)
