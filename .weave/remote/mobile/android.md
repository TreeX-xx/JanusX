---
id: remote-mobile-android
role: requirement
state: confirmed
progress:
  stage: active
  summary: 已有手机配对、设备授权和终端传输，跨网连接与真机操作仍在联调。
rules:
  - remote-mobile-pairing
sources:
  - path: .weave/blueprint/documents/assets/requirements-373a503e.md
    at: 手机扫码配对并操作真实终端 · 旧版勾选 0/10
    sha256: 67e07e25c4014c1eb30cfe7b739adf663c84a4059da9641ad902bb9187339e34
inputs:
  - src/main/remote/mobile-session.ts
  - src/main/remote/mobile-host.ts
  - apps/android-lab/terminal/terminal.ts
  - tests/unit/mobile-handshake.test.ts
  - tests/unit/mobile-terminal-stream.test.ts
checks:
  ac-1:
    expect: 无需 JanusX 账号或组织，手机扫码、电脑确认后配对。未批准与已撤销设备无法查看或操作终端。
  ac-2:
    expect: 手机从异网真实请求新建 Claude Code，电脑观察到新真实终端及对应运行进程，并验证所选工作区正确。请求重试不重复创建。
  ac-3:
    expect: 手机连续收到真实 Claude Code 输出，提交输入后看到实际响应。不是合成主机或模拟回显。
  ac-4:
    expect: 断线重连可恢复同一终端输出，缺口明确处理，不重复执行输入。断线不结束电脑端进程。
  ac-5:
    expect: 真实手机跨网报告选中 UDP 非 relay 路径。覆盖配对拒绝、撤销、启动失败与连接失败场景。
  ac-6:
    expect: 远程开关默认关闭，设置关闭后入口和服务均关闭。不能绕过 UI 直接启动，已启动的电脑终端不被结束。
  ac-7:
    expect: 默认授权当前工作区，手机新建 Claude 后对应电脑工作区出现终端和运行状态。远程面板可跳转查看。
  ac-8:
    expect: Android 真机正确显示连续终端屏幕、中文和控制序列重绘，支持适宽/放大/滚动、软键盘输入和旋转。重连恢复同一终端，输出缺口触发同步。
  ac-9:
    expect: 桌面二维码显示剩余有效时间，到期自动刷新，旧码不能用于新的配对。刷新不打断已授权连接、不撤销既有授权、不结束终端进程。
  ac-10:
    expect: 桌面在手机连接过程中持续展示信令、UDP 协商、等待批准及授权/失败状态，不要求打开调试工具才能确认进度。
---
# 手机扫码配对并操作真实终端

远程协作开关控制服务入口。电脑指定已登记工作区并批准手机，手机按授权操作真实终端，电脑可主动撤销。连接问题按[握手阶段](pairing.md)定位。
