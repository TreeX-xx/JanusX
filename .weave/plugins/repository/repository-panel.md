---
id: plugins-repository-repository-panel
role: decision
state: confirmed
inputs:
  - tests/e2e/repository.spec.ts
---
# 仓库侧栏与当前项目

面板可跟随左侧工作区或固定在指定仓库。固定后浏览其他项目不会重定向读写。切换仓库时丢弃迟到的旧请求结果，保留属于原目标的草稿。
