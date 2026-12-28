# SuperAgent 独立开发

候选版本为 `0.1.5`。插件 ID 仍是 `official.superagent`。插件服务和设置页可单独构建。首次使用下面的编排能力，需要加载了 `orchestration.decide` 调用端的 JanusX。仅看桌面版本号无法区分同版本的本地构建。

## 主动思考

在 SuperAgent 插件设置中打开「主动思考」后，Worker 提问、遇到明确异常或交付复核指出遗漏时，工作卡会显示建议和依据。提问时可手动填入建议再编辑，只有用户提交的答复会发给 Worker。分析没有工具权限，不会批准、重试或派工。

默认关闭。开启后会额外调用派工对话的模型，建议只保存在本次运行的内存中。设置页根据宿主 `settings.read` 返回的 `proactive` 字段显示开关。旧宿主缺少该字段时隐藏开关，单独更换插件无法启用后台分析。

## 从独立源码包开始

导出的目录包含插件源码、构建脚本、测试、依赖锁和两个公共包归档。使用 Node.js 24 和 npm 11。在解压后的目录执行以下命令。

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run check
```

`check` 依次运行类型检查、打包、SDK 清单检查和进程测试。测试用公开的 NativePeer 接口启动 `dist/service.cjs`，校验决策、无效输入和出错后的下一次请求。设置和工作区页面位于 `dist/ui`。常规 npm 依赖首次安装需要访问注册表，已有完整缓存时可以在安装命令上追加 `--offline`。

独立源码包供开发和审查。用户安装的是经 JanusX 信任的发布者签名的 `.jxp`。测试签名仅用于隔离的测试宿主。请勿将源码压缩包改名为安装包。

## 在 JanusX 仓库验证

仓库已安装开发依赖后，在仓库根目录执行以下命令。导出目录应为尚未创建的新目录。

```sh
npm run plugins:superagent:verify
npm run plugins:superagent:verify -- --export-to=./superagent-source
npm run plugins:superagent:check
```

第一条命令在仓库外用公共 SDK、UI 归档和独立锁文件安装、构建、启动服务。第二条命令额外导出可独立开发的源码。第三条命令在独立 Electron 配置目录安装测试签名包，检查停启、崩溃、同进程换包、回滚和卸载后历史可读性。它会构建测试宿主一次。测试变体只修改临时目录中的版本、别名、操作名称和复核指令。

在支持的桌面平台设置 `JANUS_SUPERAGENT_CODEX_BINARY` 为本地 Codex 可执行文件的绝对路径，再执行 `npm run plugins:superagent:check -- --with-worker` 可运行受管 Worker 用例。模型请求由测试服务应答。

SDK、UI 发布文件或插件依赖发生预期变化时，先检查来源，再执行 `npm run plugins:superagent:verify -- --update-lock` 并复查两个锁文件的差异。插件版本变更要同步 `package.json`、`manifest.json`、`package-lock.json` 与 `release.json` 的目标地址。正式分发复用 JanusX 的单插件签名流程和公开目录。版本文件本身不会发布任何内容。

## 编排接口 v1

已签名的清单在 `native.methods` 声明 `orchestration.decide`。宿主发送 `{version: 1, input: {operation, ...}}`，插件回复 `{version: 1, operation, result}`。调用限时五秒。新宿主对未声明接口的旧包保留原有行为。已声明后，超时、格式错误、取消和旧实例的迟到响应都不能触发替代派工。插件进程是经明确授权的原生代码，协议校验只限制宿主执行哪些返回值，不提供操作系统沙箱。

| 操作 | 可独立调整的内容 | 宿主保留的职责 |
| --- | --- | --- |
| `instructions` | 对话派工、并行与续接的模型提示 | 工具权限、显式意图和输入归属 |
| `history.search` | 查询别名、分词、匹配阈值与排序权重 | 按字面匹配获准记录，控制可见项目和分页 |
| `history.material` | 摘录预算、补充条数和检查项顺序 | 提供数量与检查状态，读取原文并限制跨项目共享 |
| `history.recipes` | 中英文续接操作和后续任务模板 | 固定目标项目、验证内容版本并展示待确认计划 |
| `plan.order` | 顺序、冲突串行化与验证依赖 | 计算实际路径冲突，检查依赖、环和运行中工作 |
| `group.advance` | 就绪任务的批次与优先顺序 | 校验交付、版本、可用名额、取消状态和启动条件 |

历史操作在 `src/recipes.ts` 定义。每包最多四项，基于 `fix` 或 `extend`，各自可以追加一到三步。每步使用同一项目的当前目录，依次等待上一步交付。用户先看完整目标，再决定是否运行。界面只回传操作标识、定义摘要和语言，宿主会重新读取定义。复核模板中的只读要求是任务指令，实际工具权限仍由宿主执行。

并行计划和工作组最多八步。插件只接收步骤位置和必要的依赖、状态、角色或冲突信息。新增跨项目授权、执行引擎、存储格式、原生界面或 IPC 能力需要相应的宿主支持。
