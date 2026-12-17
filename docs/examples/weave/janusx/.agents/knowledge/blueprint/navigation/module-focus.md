---
id: module-focus
role: requirement
state: confirmed
sources:
  - path: .agents/knowledge/blueprint/navigation/assets/navigation-walkthrough.md
    at: 关注定位
    sha256: 97b2ef5461d95bc9e28acd59bcbe724e874e7b3ccc8fe8377b79a0defbb17d7d
checks:
  locate:
    expect: 通过关注工具连续定位不同模块的文件后，可以逐次返回并恢复原来的选择与视口。
    rules: [shared-navigation]
    inputs:
      - plugins/blueprint/src/ui/App.tsx
      - plugins/blueprint/src/ui/Graph.tsx
---
# 通过关注工具跨模块定位后可以逐次返回

用户明确请求定位某个文件时，进入该文件所属模块并预览。普通读取只更新访问记录和高亮，保留当前页面。

参见 JanusX [关注工具需求](../../../../../../../../.agents/notes/blueprint/navigation/requirements/module-focus-navigation.md)的 AC-2 和 AC-3。此处只检查跨模块定位后的返回行为。验证时应从关注工具发起定位，单独操作画布无法覆盖这个入口。
