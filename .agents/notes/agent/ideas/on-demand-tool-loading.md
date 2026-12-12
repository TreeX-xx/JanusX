---
{
  "schema": "harness-note/2",
  "id": "04481630-2a56-47b8-8005-36e154e9f150",
  "kind": "idea",
  "lifecycle": "draft",
  "created": "2026-12-12",
  "updated": "2026-12-12T16:57:40.180Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/95ec5f71-33e3-4f71-aa05-d3e725c33b10"
}
---

# Janus 工具按需加载与 MCP 延迟启动

## Intent

优先减少 Janus 自有模型请求中重复发送的工具定义，同时避免为一次简单对话启动大量不使用的 MCP 服务。[现有 MCP 连接](../../../../src/main/agent/runtime/configured-mcp.ts)已有延迟连接和按白名单准备的路径。先分别测量工具定义占用和实际进程启动开销。外部 Codex、Claude Code 的内部工具装载仍由各自运行时控制。

## 模型可见的工具

先按[权限与工作区范围](../llm-tool-runtime.md)筛出可用工具。高频核心工具和当前角色必需工具提供完整参数说明，其余工具先给稳定的短索引。模型搜索工具或使用相关技能后再加载完整定义。直接点名尚未加载的工具时，先返回说明和参数要求，不执行有副作用的操作。

已加载的定义按首次加载顺序追加，避免重排已有内容。恢复会话时重新核对权限和版本，已撤销的工具立即失效。普通配置更新可从下一轮生效，单轮内模型看到的参数定义与实际处理程序必须匹配。参考 [Open Vetta 工具索引](https://github.com/openvetta/open-vetta/blob/9a3a628400600086ce25e1090dbfc3f1fc9db6fe/docs/adr/0168-progressive-disclosure-for-all-non-core-tools.md)和[轮次配置](https://github.com/openvetta/open-vetta/blob/9a3a628400600086ce25e1090dbfc3f1fc9db6fe/docs/adr/0069-turn-bound-runtime-generations.md)。

## MCP 服务与验证

对有有效清单缓存的本地 stdio 服务，评估首次真实调用才启动进程，并发请求共用一次启动。缓存按配置和版本区分，避免写入凭据。连接后核对真实清单，定义改变时拒绝过时参数并提供新说明。参考 [Open Vetta 的 MCP 缓存](https://github.com/openvetta/open-vetta/blob/9a3a628400600086ce25e1090dbfc3f1fc9db6fe/docs/adr/0165-lazy-start-for-stdio-mcp-servers.md)。

用相同模型和任务对比工具定义 token、首次选对工具比例、额外模型调用、首轮等待、首次工具调用耗时和进程数。覆盖冷启动、缓存命中、切换工作树、权限收回、工具升级和会话恢复。

## Open questions

哪些工具应始终可见？不同模型在什么规模下值得多一次搜索？缓存多久失效，如何在不支持动态工具的入口保留完整可用工具集？
