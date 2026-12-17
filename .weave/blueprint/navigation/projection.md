---
id: blueprint-navigation-projection
role: decision
state: confirmed
inputs:
  - plugins/blueprint/src/ui/weave/model.ts
  - plugins/blueprint/src/ui/weave/Canvas.tsx
---
# 结构、关联与画布位置

模块树表示长期归属。结构边只连接明确声明依赖的模块，普通引用和验收前置有各自的含义。移动视口或查看文档只更新本机状态。点击预览、进入层级和返回共享一条导航历史。
