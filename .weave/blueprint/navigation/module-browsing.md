---
id: blueprint-navigation-module-browsing
role: requirement
state: confirmed
progress:
  stage: done
  summary: 可单击预览、逐层进入模块，返回时恢复原先的选择和画布位置。
rules:
  - blueprint-navigation-projection
sources:
  - path: .weave/blueprint/navigation/assets/navigation-walkthrough.md
    at: 画布返回
    sha256: 97b2ef5461d95bc9e28acd59bcbe724e874e7b3ccc8fe8377b79a0defbb17d7d
  - path: .weave/blueprint/documents/assets/requirements-373a503e.md
    at: 模块浏览、预览与逐级返回 · 旧版勾选 9/9
    sha256: 67e07e25c4014c1eb30cfe7b739adf663c84a4059da9641ad902bb9187339e34
inputs:
  - plugins/blueprint/src/ui/graph/module-browsing.ts
  - plugins/blueprint/src/ui/graph/navigation-history.ts
  - plugins/blueprint/src/ui/Graph.tsx
  - tests/unit/blueprint-plugin-navigation.test.ts
checks:
  ac-1:
    expect: 内嵌和工作台蓝图均移除“系统结构 / 全部 Note”切换。搜索与定位不再自动进入旧模式。
  ac-2:
    expect: 单击模块在左侧显示对应 module.md 的真实内容，保持当前浏览范围。切换选中模块后预览随之更新。
  ac-3:
    expect: 双击模块进入以该模块为边界的浏览界面，显示所属文件并保留子模块浏览入口，不混入兄弟或无关模块文件。当前范围可辨认。
  ac-4:
    proof:
      basis: 01db6352c7199a1a618b4e56f91241f67283d7a1adff5c8a1fc434ac565fd25e
      method: "npm run test:unit -- tests/unit/blueprint-plugin-navigation.test.ts -t \"enters nested modules and restores selected nodes and zoom on back and forward\""
      result: pass
    expect: 模块内浏览可返回进入前的层级，并恢复选中、预览和视口。连续进入子模块后仍能逐层返回。
  ac-5:
    expect: 模块节点与文件节点具有可辨认的结构或轮廓差异，不只靠颜色或名称。模块可进入的含义清晰，具体视觉方案经交互检查确认。
  ac-6:
    expect: 完整来源搜索、Chat 文档定位、未归属与历史文档访问、解析诊断和无模块仓库入口保持可用。选择已归属文件能进入正确模块并预览，双击没有旧展开动作的副作用。
  ac-7:
    expect: 进入模块后，当前模块自身作为本页父节点保留在画布上方，并连接直属内容。进入更深子模块时同样保留该子模块，空模块也显示自身。重复双击本页父节点不增加返回层级。
  ac-8:
    expect: 单根项目首页直接使用根模块页的范围与分行布局，包含根直属文件。面包屑从根模块名开始，无重复“蓝图概览”。重复进入根节点不增加历史或切换布局，搜索、Chat 与返回使用同一首页。多根聚合页与无模块入口仍可访问。
  ac-9:
    expect: 两种蓝图入口均移除常驻“蓝图信息”和“组合蓝图”，有扫描问题时从“更多”打开诊断，读取失败时从错误页打开。正常状态无异常提示，异常时可读到本工作区诊断，外部工作区引用静默。来源窗口不改变模块范围或画布布局尺寸，Tab 保持在窗口内，Escape 关闭后焦点返回入口且不关闭右侧会话。当前模块接口留在左侧，本工作区提供方仍能定位到准确来源。
---
# 模块浏览、预览与逐级返回

从项目进入模块，单击预览原文，双击模块标题或使用箭头进入。浏览子模块后，返回应恢复先前选中的文档和画布位置。

## 如何确定浏览范围
<!-- weave: architecture id=scope -->

按当前模块和最近归属读取直属文件。单根项目从根模块开始，多个根模块共同组成入口。跨模块引用不改变归属。
