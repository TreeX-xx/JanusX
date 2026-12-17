---
id: blueprint-performance
role: requirement
state: confirmed
progress:
  stage: done
  summary: 旧版已实现首屏按需加载，后续刷新只处理发生变化的内容。
sources:
  - path: .weave/blueprint/documents/assets/requirements-373a503e.md
    at: 旧蓝图首屏与增量刷新 · 旧版勾选 3/3
    sha256: 67e07e25c4014c1eb30cfe7b739adf663c84a4059da9641ad902bb9187339e34
inputs:
  - scripts/performance/blueprint-open.mjs
checks:
  ac-1:
    expect: 进入蓝图无全量解析：热缓存下 projection 零 YAML/mdast 重算，传输不带全文。
  ac-2:
    expect: 无关刷新零开销：focus 返回与无变更事件不触发 reload，真变更走补丁或单次全量。
  ac-3:
    expect: 首屏一次提交：节点一次性挂载，动画纯 CSS，无 JS 分批。
---
# 旧蓝图首屏与增量刷新

首屏先显示项目、直属模块、直属文档和可读原文。完整图谱随后补齐，保留用户选择和视口。相同项目、相同语料和新进程条件下比较首次打开与关闭重开，分别报告中位耗时。
