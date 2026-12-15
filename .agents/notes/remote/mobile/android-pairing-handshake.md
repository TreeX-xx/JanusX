---
{
  "schema": "harness-note/2",
  "id": "c1f8b8a9-04b5-437c-b73a-6053b4edf498",
  "kind": "note",
  "lifecycle": "accepted",
  "created": "2026-10-20",
  "updated": "2026-12-12T05:53:44.216Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/8102df60-db07-44d7-b22c-eea02059a8fd",
  "tags": ["remote","android","pairing","verification"]
}
---

# Android 与桌面配对握手

手机扫码后先连接信令，再交换经过二维码密钥认证的 SDP，建立 UDP DataChannel，最后提交设备申请。电脑收到申请后才显示批准按钮。`SIGNAL connected` 仅表示 WebSocket 打开；关闭电脑远程时手机收到信令断开，也不能证明此前建立过 P2P。主动重连产生的旧连接 CLOSED 日志不应混入新连接状态。

## 入口与设备批准

[桌面面板](../../../../src/renderer/src/components/MobileRemoteControl.tsx)选择网卡与允许访问的工作区。[移动宿主](../../../../src/main/remote/mobile-host.ts)复核功能开关和构建范围，生成带有效期的邀请。手机扫描或粘贴邀请，信令交换后由电脑批准设备。过期、被拒绝或撤销的身份不能继续使用工作区权限。

### 0.1.12 WebView 脚本兼容

早期手机能发送输入却看不到终端回显。原 WebView 在解析空值合并运算符时失败，脚本还没开始初始化。降低构建语法目标并兼容旧全局对象后，旧 Chromium 复现环境和后续真机反馈均确认空白问题已修复。排查时先区分脚本启动、终端订阅与网络状态。图标的 CSP 警告不能证明脚本或传输失败。

## 终端身份、输入与回放

[移动会话](../../../../src/main/remote/mobile-session.ts)在获准工作区启动或连接电脑上的终端。创建和输入按请求身份去重，输出按序号订阅、回放和同步。Android 的[工作台](../../../../apps/android-lab/terminal/Workbench.tsx)展示终端屏幕，控制序列交给终端组件。断开手机或关闭远程服务后，电脑端进程可以继续运行。

二维码轮换、重新配对与传输重试要隔离旧邀请和旧连接。设备授权、所选工作区和终端身份需要逐项匹配。

## 异网信令与失败诊断

先核对信令是否可达，再核对双方是否收到并应用同一轮的候选、是否建立 DataChannel，最后核对设备批准与终端订阅。信令服务只处理协商。受限网络下直连可能失败，不能凭一次失败判断整条网络不可用。早期浏览器试验见[传输取舍](connection-lab.md)。

## v0.9.4 局域网测试发行与 v0.9.5 边界

[0.9.4 发布说明](../../../../docs/releases/v0.9.4.md)只覆盖局域网测试。Android 的 [Gradle 配置](../../../../apps/android-lab/app/build.gradle)区分 LAN 与开发构建，两者应用标识不同。LAN 版限制配对地址并拒绝 STUN，开发版可配置远程信令。此前计划中的跨网与长期连接验证仍需单独核实。

## 验证与边界

用户已确认早期 Android 空白屏修复。真实异网设备、长时间输入输出、软键盘、旋转、断线回放、拒绝与撤销仍按[移动终端验收条件](requirements/android-remote-terminal.md)逐项记录。模拟器或一次连接成功无法覆盖全部场景。

原始记录可在 Git `fed506c40eb46dbf8d7180ceb7c336448481341e:.agents/notes/remote/android-pairing-handshake.md` 逐项复核。
