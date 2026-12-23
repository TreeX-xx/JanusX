---
id: agent-models-native-login
role: decision
state: confirmed
inputs:
  - src/shared/native-login.ts
  - src/main/llm/native-login.ts
---
# 通道选择与原生登录

设置页分别保存引擎绑定和通道配置。选择原生模式时先探测对应 CLI 的登录状态，登录过程交给 CLI。配置通道时复核模型和协议，避免用目录可见性代替连接验证。
