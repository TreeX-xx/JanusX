---
{
  "schema": "harness-note/2",
  "id": "04481630-2a56-47b8-8005-36e154e9f150",
  "kind": "idea",
  "lifecycle": "accepted",
  "created": "2026-12-12",
  "updated": "2026-12-12T18:02:53.214Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/95ec5f71-33e3-4f71-aa05-d3e725c33b10"
}
---

# Janus 工具按需加载与 MCP 延迟启动

## Intent

Janus 对话把本轮可以使用的工具和本次模型请求需要携带的参数定义分开处理。完整定义会占用上下文，过早连接本地服务也会拖慢无关请求。桌面应用通过[聊天编排器](../../../../src/main/llm/chat-orchestrator.ts)启用按需加载，作用于普通 Janus、Island 和 SuperAgent 协调对话。外部 Codex、Claude Code 和 Worker 的工具由各自运行时管理。

## 模型可见的工具

[引擎适配](../../../../vendor/janus-agent/on-demand-tools.patch)先按会话角色、工作区、工具白名单和现有审批范围筛选候选。[工具索引](../../../../src/main/llm/on-demand-tools.ts)只使用已获准的候选。简单问答保留原有零工具路径。明确指定工具白名单的调用方、只读配置、维护、后台与不支持工具调用的入口沿用各自的供给策略。

读取、搜索、编辑、命令、项目识别、进程查询、常用 Git 读取、任务协调和用户提问等核心工具常驻。已挂载的备忘录和 WorkflowX 工具保留原有角色限制。用户明确要求自动化、浏览器、电脑控制或其他已识别的能力时，首轮直接提供对应工具。自动化的长指引仅在相关请求或固定供给模式下附带。

其他工具在 `tool_search` 中按名称列出。搜索按准确名称、关键词和常用中文别名匹配，精确命中一项，其他查询最多六项。已加载的定义按首次加载顺序追加，原有前缀保持不变。每步上下文预算以当步实际提供的描述和参数计算。猜中未加载的名称时只加载定义，舍弃原请求的操作参数。同批次发起的调用也不能提前执行。下一步须按新定义发起调用，原有参数验证与审批仍然生效。每个用户轮次从当前授权集重建索引，工作区切换和恢复不会沿用旧的可调用列表。

参考 [Open Vetta 工具索引](https://github.com/openvetta/open-vetta/blob/9a3a628400600086ce25e1090dbfc3f1fc9db6fe/docs/adr/0168-progressive-disclosure-for-all-non-core-tools.md)和[轮次配置](https://github.com/openvetta/open-vetta/blob/9a3a628400600086ce25e1090dbfc3f1fc9db6fe/docs/adr/0069-turn-bound-runtime-generations.md)。

## MCP 服务与验证

[连接管理](../../../../src/main/agent/runtime/configured-mcp.ts)按需读取用户配置。多个服务均未建立索引时，泛搜索返回可选服务，明确指定服务再探测。仅有一个启用服务或查询中准确指定服务名时可直接探测。命中本地 stdio [清单缓存](../../../../src/main/agent/runtime/mcp-catalog.ts)时，搜索和白名单准备无需启动进程。首次实际调用共用一次连接，先向服务核对真实参数与说明。配置被撤销、工具消失或定义变化时拦截旧调用，新轮次按当前定义重新搜索。HTTP 服务不落盘缓存。

缓存以清单格式版本、服务名和配置摘要区分，存放工具名、描述和输入结构。磁盘文件有效期 24 小时，单文件最多 2 MiB，使用系统安全存储加密。没有安全存储、内容损坏或过期时重新探测，不写入明文配置和凭据。已加载的内存清单在首次实际调用时重新核对。[浏览器](../../../../src/main/browser/control-broker.ts)共享固定版本的工具元数据，各回合的操作授权和标签页归属保持独立。[电脑控制](../../../../src/main/computer/chat-tools.ts)在首个允许的操作时连接，配置代次改变后旧会话无法启用新驱动。项目 WorkflowX 在需要提供工程规则时仍独立握手。参考 [Open Vetta 的 MCP 缓存](https://github.com/openvetta/open-vetta/blob/9a3a628400600086ce25e1090dbfc3f1fc9db6fe/docs/adr/0165-lazy-start-for-stdio-mcp-servers.md)。

[引擎对照](../../../../tests/unit/llm/janus-agent-ports.test.ts)使用相同输入、核心工具、自动化定义和模拟浏览器工具，首轮工具定义估算从 1,686 降到 774 token。该样本仅衡量工具定义。[SDK 回放](../../../../tests/unit/chat-model-stream.test.ts)验证猜测名称不会执行原操作。[本地进程测试](../../../../tests/unit/mcp-catalog.test.ts)用两个真实 stdio 测试服务及模拟安全存储验证泛搜索零启动、缓存命中零启动、并发首用单次启动、配置撤销、工具升级和跨会话失效。26 个文件中的 236 项定向单测和集成测试、两项构建后桌面自动化回归通过。桌面使用本地模型响应夹具。已验证[引擎发布清单](../../../../vendor/janus-agent/manifest.json)与两个依赖锁，Blueprint 独立构建通过。

## Open questions

模型未直接命中工具时，搜索可能额外消耗一次模型往返。后续可按模型与工具集规模比较首选命中率、实际计费 token、首轮等待和首次工具耗时，再调整常驻工具与直达条件。真实线上模型和不同操作系统的密钥存储仍需分别评估。
