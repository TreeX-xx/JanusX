---
id: remote-mobile-pairing
role: decision
state: confirmed
inputs:
  - src/renderer/src/components/MobileRemoteControl.tsx
  - src/main/remote/mobile-host.ts
  - tests/e2e/mobile-remote-rail.spec.ts
---
# 扫码建立设备连接

二维码携带一次性协商信息。手机先连接信令，用二维码密钥认证 SDP，再经 DataChannel 提交设备申请。电脑收到申请并批准后，设备才有指定工作区的操作权。

## 直连限制
<!-- weave: architecture id=transport -->

Android 试验使用原生 WebRTC、UDP 候选和可选 STUN，禁用 TURN。信令连通不能证明数据通道可达。网络阻断时展示失败阶段，重连忽略旧通道迟到的回调。
