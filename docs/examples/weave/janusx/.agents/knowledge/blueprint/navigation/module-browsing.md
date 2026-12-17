---
id: module-browsing
role: requirement
state: confirmed
sources:
  - path: .agents/knowledge/blueprint/navigation/assets/navigation-walkthrough.md
    at: 画布返回
    sha256: 97b2ef5461d95bc9e28acd59bcbe724e874e7b3ccc8fe8377b79a0defbb17d7d
inputs:
  - plugins/blueprint/src/ui/graph/module-browsing.ts
checks:
  restore:
    expect: 进入子模块再返回，恢复原模块、选中节点、画布位置和缩放。
    rules: [shared-navigation]
    inputs:
      - plugins/blueprint/src/ui/Graph.tsx
      - tests/unit/blueprint-plugin-navigation.test.ts
    proof:
      basis: b52d6b1a4ef966be5c33241eff115ffc9aeec5e7d8e23e49cb9fe6e18d02c913
      method: 'npm run test:unit -- tests/unit/blueprint-plugin-navigation.test.ts -t "enters nested modules and restores selected nodes and zoom on back and forward"'
      result: pass
  home:
    expect: 单根项目直接显示根模块及直属内容，重复进入根节点不增加返回层级。
    inputs: [plugins/blueprint/src/ui/graph/navigation-history.ts]
---
# 进入蓝图子模块后能回到原来的位置

用户单击模块时可以预览说明，双击才进入内部。查看子模块后，用户希望回到离开时正在阅读的节点，继续刚才的浏览。

## 如何确定当前范围与返回位置
<!-- weave: architecture id=browse-scope -->

[模块浏览逻辑](../../../../../../../../plugins/blueprint/src/ui/graph/module-browsing.ts)根据模块归属选出本页的父节点、直属子模块和直属文件。跨模块引用不会改变文件归属。

### 返回时恢复什么

[导航历史](../../../../../../../../plugins/blueprint/src/ui/graph/navigation-history.ts)的每条记录包含浏览范围、选中节点和可选视口。进入子模块时保留上一条记录，返回时恢复其中的坐标与缩放。

## 单根项目直接打开根模块
<!-- weave: decision id=root-home -->

单独的概览页会重复显示根模块的内容，还会让用户多退一层。单根项目让首页与根模块共用一个入口。多根项目仍保留聚合页。

## 工程依据

参见 JanusX [模块浏览需求](../../../../../../../../.agents/notes/blueprint/navigation/requirements/module-browsing.md)的 AC-2、AC-3、AC-4、AC-8。[嵌套模块测试](../../../../../../../../tests/unit/blueprint-plugin-navigation.test.ts)覆盖这里的返回条件。工作台完整预览与首页行为另行验收。
