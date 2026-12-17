---
id: shared-navigation
role: decision
state: confirmed
inputs:
  - plugins/blueprint/src/ui/graph/navigation-history.ts
---
# 画布浏览与关注定位共用导航历史

用户可能先用画布进入子模块，再通过关注工具定位另一模块的文件。两种入口共用一条历史，用户按返回时才能按实际访问顺序逐步回到原先的位置。只改变关注集合的操作不触发跳转。
