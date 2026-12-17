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

依赖图只展示当前层级内的显式依赖，箭头指向被依赖的模块。悬停或选中模块时，蓝色实线指向它依赖的模块，青绿色虚线从使用它的模块引入。悬停不切换原文，移开后恢复选中状态。模块密集时，依赖图显示关系数量，切回「按模块浏览」可查看文档列表。
