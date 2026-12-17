---
{
  "schema": "harness-note/2",
  "id": "85162391-c49a-4d64-b5fa-75d915489d51",
  "kind": "note",
  "lifecycle": "draft",
  "created": "2026-10-24",
  "updated": "2026-12-17T12:02:56.424Z",
  "class": "architecture",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/f12d99b4-c116-48dc-96d9-e3ac74ae41cd",
  "relations": [
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/607e1d4b-8bf4-43c7-af1f-97da9ae9e30b"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/96a2f5cd-166e-4982-a444-7640858f0a5f"},
    {"type":"related-to","target":"note://972afef3-2fc7-49de-a3ee-7e041225d28c/f12d99b4-c116-48dc-96d9-e3ac74ae41cd"}
  ]
}
---

# 蓝图插件的独立构建、授权与迁移

## 目标与当前状态

[蓝图插件](module.md)的 1.1.0 源码候选提供两个工作台。原蓝图沿用既有 Note、讨论和审核服务。蓝图 Plus 通过[脉络 MCP](note-mcp.md)读取项目模块、需求、决策、想法和资料。模块总览、需求看板、关联聚焦与文档追溯共用选中项和阅读面板。只在打开原文时读取正文，收藏保存在工作树对应的插件存储中。讨论、审核和时间旅行留待后续。版本以[清单](../../../plugins/blueprint/manifest.json)和[发布声明](../../../plugins/blueprint/release.json)为准。

## 代码与发布归属

[插件源码](../../../plugins/blueprint/)分别维护原生服务、界面与内部数据类型。宿主提供[插件安装与授权](../plugins/module.md)，蓝图通过公开能力访问项目和模型。桌面包排除插件目录，插件版本可单独发布。签名包的来源与兼容性以目录、发布描述和实际验签结果为准。

## 固定引擎与独立构建

宿主与蓝图共同使用 [vendor 中的固定引擎](../../../vendor/janus-agent/)。构建会校验现有归档的内容并直接复制。SDK、界面与其他从源码发布的公共包按 npm 发布清单打包，发布文件中的注释变化也会影响归档哈希。

从仓库根目录执行 `npm run plugins:blueprint:verify`，在仓库外执行依赖安装、类型检查和双端构建。核对依赖更新时比对[归档清单](../../../plugins/blueprint/build-dependencies.lock.json)和[安装锁](../../../plugins/blueprint/package-lock.json)，确认变化对应预期文件。[归档测试](../../../tests/plugins/public-archives.test.mjs)覆盖固定归档、缓存命中与损坏处理。

## 无 Release 的本地使用

查看 JanusX 现行工程知识时，选择正式工作树并打开蓝图 Plus。它从[项目入口](../../../.weave/module.md)读取精简后的脉络主题。历史 Note 的迁移基线为 Git `373a503e`，原路径供旧蓝图、源码和校验脚本继续引用。新知识维护在所属模块下，无需将同一主题同步改写两份。

`npm run dev:blueprint` 构建并签名蓝图与脉络，在独立的开发配置中安装，初始均为停用。添加[示例项目](../../../docs/examples/weave/project/.weave/network/reconnect.md)所在的 `docs/examples/weave/project`，在插件管理里为同一项目启用两者，从工具箱打开蓝图 Plus。可直接阅读、追溯和编辑，无需配置模型。只构建使用 `npm run dev:blueprint -- --prepare-only`。本地签名只在明确配置了对应公钥的本机构建中有效。

在仓库根执行 `node scripts/plugins/blueprint-sample.mjs` 可生成[工程文档副本](../../../scripts/plugins/blueprint-sample.mjs)。把命令输出的目录加入开发桌面。每次新建 `.cache/blueprint-local/samples/JanusX-…`，保留目录与正文，用临时文件头演示模块和需求。原有勾选不作为已通过的证明。此脚本只在开发机创建样例，插件没有旧格式导入流程。

## 单文件包与本地导入

在插件管理中选择一个自包含的 .jxp 文件。主进程检查文件大小、签名、归档与内容摘要、平台和宿主兼容性，失败或取消时保留原有版本。目录下载和本地导入复用安装流程。导入后仍需审阅权限、选择项目并启用。构建和调试入口见[插件说明](../../../plugins/blueprint/README.md)。

## 工作区访问与凭据

安装、启用和授予项目访问权分别记录。应用级设置可在没有项目的情况下打开，项目视图需要可用的上下文。蓝图 Plus 先检查两个插件的签名、启用状态及当前项目授权。缺少脉络时显示管理入口。没有项目知识时，用户可预览并确认创建 `.weave/module.md`，打开页面本身不会创建文件或迁移已有 Note。用户取消授权后，先前页面的请求不能继续写入。

密钥由宿主在声明过的凭据槽中保管。设置只显示是否已配置，可替换或清除。模型与审核配置见[审核设计](review/note-content-review.md#设置与-llm-配置前置条件)。

## 切换工作树

[工作区选择器](workspaces/module.md)切换的是已存在的工作树。宿主复核目录身份并重新绑定页面，画布、正文、建议与维护请求使用新的根。旧页面上的异步响应不能覆盖新页面。切换视图不创建分支或执行 Git checkout。没有 Note 的工作树显示空态，无法读取时显示具体原因。

## 生命周期、数据与兼容性

安装记录、授权、私有设置和工程原文各自独立。旧蓝图数据先在插件侧识别，导入项目时显示预览并核对目标版本。迁移中断后应从已提交的数据恢复，避免重置后来修改的阈值或覆盖原文。参见[旧数据恢复](../../../tests/unit/blueprint-legacy-data.test.ts)和[导入预览](../../../tests/unit/blueprint-legacy-import-ui.test.ts)。

## 首次加载和大项目读取

大项目曾因一次传输完整图和正文快照超出原生服务的响应上限而加载失败。分片传输要绑定项目根和页面身份，读取期间保持快照一致。页面切换或释放后丢弃旧结果。索引忙时可以有限重试读取，写入结果未知时不能自动重复提交。

独立 UI 应在同一工具页保留画布位置、阅读区和按需显示的讨论区。来源诊断和关注列表使用弹层，避免刷新时把用户正在看的节点挤出视野。界面归[导航](navigation/module.md)，文档身份和读取归[文档服务](documents/module.md)。

[蓝图 Plus](../../../plugins/blueprint/src/ui/plus.tsx) 从项目根进入总览。模块按归属展开，只给明确声明的 `dependsOn` 画依赖线。大范围先展开分区，有依赖时可以切到关系图。[需求看板](../../../plugins/blueprint/src/ui/weave/work.ts) 用 `needs` 判断前置工作，用脉络返回的验收结果显示通过、待验证或失败。缺失引用和环路显示待核实及具体路径。无验收条件的已确认需求仍可推进，不能据此解除后续需求的阻塞。

用 ⌘/Ctrl + K 搜索文档与章节，方向键选择后回车打开。追溯时打开资料、实现或验收条件会保留原需求路径。点共用约束影响的另一条需求可以切换路径。Alt + 左右方向键逐步返回或前进，Esc 收起窄屏阅读区。原文中的相对链接仅定位索引内的文档与资料。

## 发布前的验证

- 构建时检查公开依赖、锁定归档与正式载荷。独立构建并不覆盖安装后运行。
- 用 `npm run plugins:blueprint:check` 验证同一构建产物的签名、隔离安装、授权和界面。包含两份签名包通过真实启动器加载的桌面验证。`npm run test:blueprint:local` 另测完整桌面的工具箱、工作树切换及空目录初始化。正式目录的上传、下载与升级需要单独核对。
- 在实际工作树复查空库、损坏文档、切换根目录、授权撤销、旧状态中断恢复及写入冲突。旧版本在 Windows 的签名和故障注入只覆盖对应版本，无法代表所有平台或异常断电。

原始记录可在 Git `fed506c40eb46dbf8d7180ceb7c336448481341e:.agents/notes/planning/blueprint-official-plugin.md` 逐项复核。
