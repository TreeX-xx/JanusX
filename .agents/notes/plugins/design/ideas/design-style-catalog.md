---
{
  "schema": "harness-note/2",
  "id": "9092c84e-1958-455c-bd11-13ea28757f74",
  "kind": "idea",
  "lifecycle": "draft",
  "created": "2026-12-01",
  "updated": "2026-12-12T05:24:58.735Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/41300ef4-229c-4b49-9f52-1efab7c12209"
}
---

# 设计主页的风格库

## Intent

计划在设计主页提供可浏览的风格参考，让用户先看成品示例，再决定是否用它新建。当前已定义目录和创建接口，风格包、数据源和画廊界面留待后续接入。[接口定义](../../../../../src/shared/design/style-catalog.ts)

风格库保留为后续规划，排在项目页面预览和独立空白设计之后。[下一阶段开发重点](../requirements/design-plugin-live-preview.md#下一阶段开发重点)

## 浏览体验

「当前预览」保留在首页上方。「我的设计」打开工作树中已保存的组件；「风格参考」展示可用于新作品的视觉方向。风格卡以页面封面为主，辅以名称、分类和一句说明。宽屏可并排比较，窄分栏降到两列或一列。卡片边框、焦点与选中态跟随工作台中性色，风格本身的颜色留在封面和示例中。

Vetta 为每套风格编写示例页，再从同一页生成静态封面。浏览时先看封面，停留或键盘聚焦时才加载单张卡的示例。点开详情可以查看更大的示例、配色和说明。「使用」是独立于浏览的动作。[Vetta 模板结构](https://github.com/openvetta/vetta-design-templates#repository-layout) · [画廊实现](https://github.com/openvetta/open-vetta/blob/8c8c39a55c709fd43ab72c367ce070fdc5d35634/packages/plugins/presets/vetta-ui-design/src/gallery/DesignSystemGrid.tsx#L31-L59)

## 模块与接口

| 模块 | 职责 |
| --- | --- |
| 作品库 `DesignLibraryAPI` | 现有 `list(scope)`、`save(scope, source, name)` 按工作树管理用户作品。[现有设计接口](../../../../../src/shared/ipc/design.ts) |
| 风格目录 `DesignStyleCatalog` | `list(locale)` 只返回展示卡片所需的摘要，`getDetail(style, locale)` 按版本读取说明和可选示例。两项读取都独立于项目和会话。 |
| 从风格新建 `DesignStyleCreator` | 用户选定风格、名称和保存位置后，由宿主按 `id + version` 解析资源并创建组件。返回工作树相对入口，供现有预览和作品保存流程使用。用户取消则返回 `null`。 |

风格 ID 建议使用「发布者/名称」。封面和示例由数据源解析，界面只消费可展示的资源。后续可以先接本地风格包，再决定是否接远程目录。详情所指的版本已下架时，提示刷新或重新选择。创建使用用户看到的版本，避免目录更新后生成另一套效果。

## 首次接入时的验收

- 只浏览目录、打开详情、返回主页时，项目文件和当前会话草稿保持原样。静态封面浏览无需启动项目开发服务。
- 点「用此风格新建」并完成保存后，现有预览打开新组件，新作品可从设计库找回。取消保存或风格版本失效时，工作树里不留下半成品。
- 单张封面缺失时，名称和说明仍可辨认。工作台控制使用主题中性色，窄分栏可完整浏览和返回。

## Open questions

首批风格内容、随安装包分发还是单独下载，以及风格资料随项目保存的格式，在接入首个数据源时确定。
