---
id: sessions-records-replay
role: idea
state: draft
---
# Hook 事件重放与旧进程隔离

若启动或崩溃恢复持续丢失事件，试验有上限的本机事件缓冲，注册表加载后按序重放。用启动令牌拒绝同一终端旧进程的迟到事件，并验证重放幂等性。
