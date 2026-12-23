---
id: handoff
role: requirement
state: confirmed
progress:
  stage: done
  summary: 用户可主动切换到已授权设备，继续原会话。
rules: [device-auth]
inputs: [src/handoff.js]
checks:
  transfer:
    expect: 新设备获准后，用户可以在新设备继续原会话。
    proof:
      basis: 2e29918a7449110d6f974cca003fadd96bfb018dcf3723c99b4760247857d39d
      method: 在原设备打开会话，授权新设备，检查续接后的会话标识。
      result: pass
---
# 跨端续接

用户主动切换设备时才发起续接，避免其他设备上线打断当前操作。
