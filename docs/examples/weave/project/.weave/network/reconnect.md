---
id: reconnect
role: requirement
state: confirmed
progress:
  stage: active
  summary: 已支持原设备自动重连，设备撤销后的处理仍在完善。
sources:
  - path: .weave/network/assets/interviews/interview.txt
    at: "第 2 行"
    sha256: 566e235e7f3f4036e7e500171ee8d3a42bf02ee83ce6917aaed811ffc773d417
rules: [device-auth]
inputs: [src/reconnect.js]
checks:
  resume:
    expect: 授权有效时，恢复原会话且无需再扫码。
    proof:
      basis: 80ceda211656b6d629b808ce90de5d2d28a56e1f287a121f40b2d4813f8b8704
      report:
        path: .weave/network/assets/reports/reconnect.json
        at: restore-session
        sha256: fe94722c386c87ae57b250e83ad53595582923805238a4a3275d345276fa4434
  revoked:
    expect: 断网期间设备被移除时，恢复网络后要求重新配对。
---
# 弱网自动重连

短暂断网时用户还在使用同一台设备。选择自动恢复，省去寻找原会话的操作。
