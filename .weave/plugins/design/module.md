---
id: plugins-design
role: module
state: confirmed
dependsOn:
  - workspace
inputs:
  - plugins/design/src/DesignComments.tsx
  - plugins/design/runtime/inspector.mjs
  - src/shared/design/panel.ts
  - src/renderer/src/design/PackagePanel.tsx
  - plugins/design/src/DesignHome.tsx
  - plugins/design/src/DesignGallery.tsx
  - plugins/design/src/design-covers.ts
  - src/preload/design-thumbnail.ts
  - plugins/design/src/DesignPanel.tsx
  - plugins/design/src/DesignPanel.module.css
  - plugins/design/src/DesignPreview.tsx
  - plugins/design/src/DesignActionMark.tsx
  - plugins/design/manifest.json
  - src/main/design/preview.ts
---
# 设计画布与实时预览

让用户在工作台中预览本地组件、HTML 和项目页面，将选中元素引用到当前会话，或在独立画布上继续设计。

## 从选中元素到会话
<!-- weave: architecture id=structure -->

宿主按工作树解析组件和页面，预览服务可以复用。用户选取元素后主动加入会话草稿。设计库记录跨会话条目，移除登记保留源文件。独立画布可以脱离已有工程创建。

首页保留当前会话的返回预览入口。新建入口位于标题旁，导入文件和打开项目页面位于作品区。设计库和独立设计以自适应网格显示作品，最近预览中的已保存条目也可显示小图。

插件从可见画布获取缩略图，在画布就绪、保存作品和返回主页时核对当前来源。项目封面按工作区、工作树和来源区分，独立设计按标识区分。封面保存在插件本地 IndexedDB，按条目更新时间校验，在卡片接近可见区域时读取。未生成封面时保留图标，浏览设计库无需启动各个预览服务。移除卡片时清理对应缓存。

画布在设计模式下把选取和引用操作放到底栏。选区变化时保持预览尺寸稳定，确保连续点击能定位到同一元素。

画布批注保存在当前工作树与会话的运行时状态中，每个会话最多 20 条，按设计来源和元素定位。预览文档只接收元素定位信息，批注内容和输入框保留在插件面板。标记按预览视口的相对坐标定位，避免改变画布尺寸。元素失效后仍可从列表查看和删除批注。固定批注仅记录内容，用户可另行选择放入终端或发送修改。
