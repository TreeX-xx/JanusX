---
id: remote-feishu
role: requirement
state: confirmed
progress:
  stage: active
  summary: 已接入飞书通知与会话控制，真实租户扫码、终端切换和重启续接仍在联调。
rules:
  - remote-gateway
sources:
  - path: .weave/blueprint/documents/assets/requirements-373a503e.md
    at: 飞书连接与远程会话操作 · 旧版勾选 1/5
    sha256: 67e07e25c4014c1eb30cfe7b739adf663c84a4059da9641ad902bb9187339e34
inputs:
  - plugins/feishu/src/settings.tsx
  - plugins/feishu/src/inbound/router.ts
  - tests/unit/feishu-plugin-connection.test.ts
checks:
  ac-1:
    expect: 在允许所需权限的真实飞书租户中，首次连接可按所选用途一次扫码完成，手机收到测试私信。用户全程无需填写密钥或 ID。只接收通知时，私聊消息不能触发终端操作。
  ac-2:
    expect: 两个终端同时运行时，从其中一张卡片选中会话后，连续两条私聊输入均只送达该终端。切换后，下一条只送达新选中的终端。
  ac-3:
    expect: 批准、拒绝和停止均返回对应任务的处理结果。其他用户不能操作。重复点击、过期卡片和已处理的审批均不能触发另一次操作。
  ac-4:
    expect: 桌面重启后可复用飞书连接。终端绑定过期时只需重选会话。从只通知升级到远控时复用已有应用。关闭远控后仍可接收通知。
  ac-5:
    expect: 飞书插件可单独安装、启用和停用。旧 Webhook 可在启用后继续发送，停用后飞书进程退出。
---
# 飞书连接与远程会话操作

独立插件连接后默认接收通知。明确开启控制并完成绑定后，允许补充单行输入、处理审批或停止。群机器人 Webhook 仍只负责通知。
