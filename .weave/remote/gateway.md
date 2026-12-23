---
id: remote-gateway
role: decision
state: confirmed
inputs:
  - plugins/feishu/src/inbound/runtime.ts
  - src/main/companion/plugin-channel.ts
---
# 远程控制的授权链

飞书插件将消息和卡片转换为会话动作。宿主核验签名、启用状态、远程权限和项目范围，网关继续校验操作者、终端绑定、动作令牌并去重，记录处理结果。Android 走独立的 MobileSession 设备授权链。
