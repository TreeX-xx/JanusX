---
id: terminal-usage-ledger
role: decision
state: confirmed
inputs:
  - src/main/ipc/terminal-handlers.ts
  - tests/unit/codex-context-cli.test.ts
  - src/main/runtime-telemetry/history-usage.ts
  - src/main/runtime-telemetry/usage-ledger.ts
  - src/renderer/src/lib/usage-cost.ts
  - tests/unit/usage-cost.test.ts
  - tests/unit/runtime-telemetry-corpus-scan.test.ts
  - tests/e2e/usage-cost.spec.ts
---
# 用量账本只采集原生会话

扫描器读取原生记录并归并增量。身份绑定与数值采集分开，只有能够归属当前会话的读数才进入终端。Hook 继续承担状态与通知，重放 Hook 不得增加账本用量。

## Codex GPT 的 Fast 费用

原始 token、缓存命中率和计价覆盖量不乘倍率。按请求优先采用返回的服务档位，缺失时沿用同一会话最近的档位设置。把 `priority` 和 `fast` 视作 Fast，档位不明时按基础价估算。先按模型目录和单次请求的上下文档位算基础价，再对已计价部分按通常的 2 倍折算。可识别的 Business 优惠期按原价。估算不代表订阅余额或最终账单。Fast 占比的分母为筛选范围内可识别的 Codex GPT 用量，自动审查不参与。

实时采集只核对上次采集后的请求。后台回放按事件身份或逐请求明细与原账本核对，只补充能对账的记录，保留原有时间和用量。旧会话完成档位回放后按文件大小跳过未变化的记录。后台可分块读取至多 256 MiB 的 Codex 会话，单行和保留的原始记录各限 64 MiB。统计面板直接分页读账本，最后一页取会话摘要，每次汇总按模型复用解析后的价格。
