---
id: blueprint-navigation-focus-history
role: requirement
state: confirmed
progress:
  stage: done
  summary: 旧版区分关注和定位，跨模块跳转后可沿浏览历史返回。
rules:
  - blueprint-navigation-projection
sources:
  - path: .weave/blueprint/navigation/assets/navigation-walkthrough.md
    at: 关注定位
    sha256: 97b2ef5461d95bc9e28acd59bcbe724e874e7b3ccc8fe8377b79a0defbb17d7d
  - path: .weave/blueprint/documents/assets/requirements-373a503e.md
    at: 关注与跨模块定位 · 旧版勾选 6/6
    sha256: 67e07e25c4014c1eb30cfe7b739adf663c84a4059da9641ad902bb9187339e34
inputs:
  - plugins/blueprint/src/ui/graph/navigation-history.ts
  - tests/unit/blueprint-plugin-navigation.test.ts
checks:
  ac-1:
    expect: 工具契约能区分模块预览、进入模块和文件定位。模型提示、参数、返回说明与 UI 行为一致。已校验或已请求不能误报为画布已完成跳转。
  ac-2:
    expect: note_scope 与普通访问只维护关注/记录和高亮，不自动切换模块、选中或预览。固定、移除与历史引用保留既有语义。
  ac-3:
    expect: 模块进入与文件定位复用现有导航。模块父节点和目标能同时进入适当视野，连续跨模块定位后可逐次返回并恢复状态。
  ac-4:
    expect: 右侧多文档列表显示所属模块和主目标，支持逐项定位。位于其他模块、未归属和不可用状态不混用“隐藏待展开”。跨模块参考不会阻止主目标定位。
  ac-5:
    expect: 会话可分别获得当前浏览模块/路径、选中对象和关注集合。文件选中、页面切换与关注更新互不冒充，不改变读写授权或执行目标。
  ac-6:
    expect: 内嵌和工作台通过三级模块、跨模块多目标、空模块、无模块仓库及会话隔离回归。后台读取、重复关注、拖动和编辑期间不出现非用户发起的跳转，原有浏览与返回验收继续通过。
---
# 关注与跨模块定位

旧蓝图的关注工具维护讨论上下文。仅改变关注集合时保留当前阅读位置。显式预览、进入或定位操作写入导航历史，连续返回应依次恢复之前的选择。
