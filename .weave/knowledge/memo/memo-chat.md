---
id: knowledge-memo-memo-chat
state: confirmed
inputs:
  - src/renderer/src/components/memo/constellationLayout.ts
  - src/renderer/src/components/memo/useConstellationMotion.ts
  - tests/e2e/memo-frame.spec.ts
---
# 备忘录的手工编辑与 Chat 联动

文稿按手工顺序组织节点与记录。版本和时间是自由文本。手动操作与 Chat 共用编辑服务，发送时记录选中目标和修订，写入前重新核验。目标删除或修订变化时保留用户编辑并提示重新确认。
