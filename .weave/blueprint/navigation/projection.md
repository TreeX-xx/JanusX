---
id: blueprint-navigation-projection
role: decision
state: confirmed
inputs:
  - plugins/blueprint/src/ui/weave/model.ts
  - plugins/blueprint/src/ui/weave/Canvas.tsx
  - plugins/blueprint/src/ui/weave/dependencies.ts
---
# 结构、关联与画布位置

模块树表示长期归属。结构边只连接明确声明依赖的模块，普通引用和验收前置有各自的含义。移动视口或查看文档只更新本机状态。点击预览、进入层级和返回共享一条导航历史。

依赖图只展示当前层级内的显式依赖，箭头指向被依赖的模块。悬停或选中模块时，实线从当前模块出发，虚线指向当前模块，其余连线淡化。悬停不切换原文，移开后恢复选中状态。模块密集时，依赖图显示关系数量，切回「按模块浏览」可查看文档列表。

交互和正文沿用 JanusX 主题的中性色。选中项用底色或描边区分，正文链接用细下划线标识。颜色仅点缀内容图标和状态标记。
