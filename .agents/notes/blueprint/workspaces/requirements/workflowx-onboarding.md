---
{
  "schema": "harness-note/2",
  "id": "b69b7ec5-cbf6-4242-bd29-3b48703979c5",
  "kind": "requirement",
  "lifecycle": "archived",
  "disposition": {"reason": "桌面已移除外部工作流配置检测，原验收编号和证据供历史查询。"},
  "created": "2026-10-04",
  "class": "feature",
  "tags": ["workflowx","configuration","island","janus"],
  "codeRefs": [
    {"repoId":"972afef3-2fc7-49de-a3ee-7e041225d28c","path":"tests/e2e/desktop-harness-runtime.spec.ts","role":"test"}
  ],
  "updated": "2026-12-08T16:49:53Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/bc9c2ca8-e036-48ec-a35e-667d694460ca"
}
---

# 已退役的 WorkflowX 导入检测

## Problem

桌面曾扫描全局和当前工作区的 Claude、Codex 配置，并在 Island 和通用设置显示导入状态。该状态无法说明具体 Worker 加载了哪份规则。

## Expected behavior

用户在外部工具或仓库中管理自己的工作流。JanusX 已移除检测、定时刷新、来源展示和仓库跳转。蓝图按当前工作区的 Note 数据提供浏览和显式初始化。

## Scope

本文保留退役前的验收编号和证据。当前聊天与已有 Task 的兼容范围见[桌面接入边界](../../workflowx-v2-adoption.md)。

## Acceptance criteria

以下五项记录原检测功能的验收结果。

- [x] AC-1: 通用界面启动即检测；无工作区、无终端和 Island 关闭时仍生效。导入或切换工作区、窗口恢复和配置轮询触发复查，过期请求不能污染当前状态。
- [x] AC-2: 合并全局与工作区 Claude/Codex 证据，任一导入即已检测到，不按终端类型匹配。普通目录、README 和代码示例不能冒充安装；不确定及读取失败有独立状态。
- [x] AC-3: Island 监控以小字静态状态展示，支持查看来源、重新检测和仓库跳转，无横幅、弹窗、闪烁、自动展开或原始错误文本。
- [x] AC-4: 检测与蓝图初始化独立，不安装或更改用户配置，不校验版本和完整文件清单，不将识别结果描述为运行时已加载或 Note 已维护。
- [x] AC-5: 通用设置在外部开发工具列表上方展示当前工作区或全局环境、检测状态和来源摘要，提供来源展开、重新检测和仓库跳转；切换工作区更新内容，刷新与 Island 同步，打开设置不启动重复检测。

## Verification

2026-10-16 设置显示优化：`npx playwright test tests/e2e/workflowx-monitor.spec.ts tests/e2e/settings-layout.spec.ts --project=island --workers=1` 的 14 项通过，覆盖来源展开、刷新、工作区切换、设置与 Island 同步及设置外壳回归。Playwright 截图并人工检查纸面和深色主题在 1100/640/390px 的展开与收起状态，来源区域无横向溢出；中文设置截图一并检查。证据位于 `artifacts/workflowx-settings/`。严格类型检查、变更组件 ESLint、应用构建和国际化检查通过；Note 检查为 315 篇、0 错误、17 项已有外链诊断。全仓主题检查未通过：关于页的两处颜色及 CPA、聊天样式中的四处字体变量诊断位于本次范围之外，WorkflowX 变更无新增主题诊断。本轮仅验证浏览器真实组件与模拟 IPC，未运行真实 Electron 或打包 EXE。

`tests/unit/workflowx.test.ts` 的 7 项测试验证 IPC、工作区身份、缓存刷新、固定链接、异常收敛与异步结果隔离。`tests/e2e/workflowx-monitor.spec.ts` 的 5 项浏览器用例验证全局检测、Island 默认收起、来源、刷新、窗口焦点、工作区切换、周期检测和错误文案，并覆盖真实通用设置弹窗中的全局环境、当前工作区名称、来源摘要、常驻操作和跨界面状态同步；打开设置不产生额外检测请求。用例使用真实组件与模拟 IPC，不证明 Electron 或外部工具的实际加载。共享规则的文件系统证据见 agentX 检测 Note。

2026-10-05 设置入口验证：`npx vitest run tests/unit/workflowx.test.ts --maxWorkers=2` 的 7 项及 `npx playwright test tests/e2e/workflowx-monitor.spec.ts --project=island --workers=1` 的 5 项通过，包含主窗口允许的最小宽度 1000px。类型、修改文件 ESLint、国际化、构建和 Janus Note 检查通过，Note 检查保留 27 项明确的历史外链诊断。此前扩大 Island 回归检查为 28/31，通过临时替换检测 hook 与监控组件为空实现作对照，知识空态、聊天停靠和会话切换的相同 3 项失败仍存在；本功能的验证不将其计为通过。
