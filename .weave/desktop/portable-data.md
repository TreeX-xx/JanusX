---
id: desktop-portable-data
role: decision
state: confirmed
inputs:
  - src/main/bootstrap/session.ts
  - src/main/bootstrap/profile-migration.ts
---
# 免安装版的数据目录

免安装版使用独立的 JanusX-Portable 数据目录。安装版继续使用自己的用户目录。复制程序文件不会一并迁移会话、配置或凭据，排障前先核对实际启动的版本和目录。
