---
id: remote-mobile-streaming
role: decision
state: confirmed
---
# 移动端分流执行进度与正文

iPhone 原型按回合接收有序事件，开始时立刻显示执行状态，同阶段的命令合并为步骤。正文节流以上次绘制为起点，连续输出也会按时刷新。结束时排空缓冲区。
