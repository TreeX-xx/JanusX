---
id: workbench-appearance-entrance
role: requirement
state: confirmed
sources:
  - path: .weave/blueprint/documents/assets/requirements-373a503e.md
    at: 启动时依次呈现工作台 · 旧版勾选 0/7
    sha256: 67e07e25c4014c1eb30cfe7b739adf663c84a4059da9641ad902bb9187339e34
inputs:
  - src/renderer/src/components/TerminalSelector.tsx
checks:
  ac-1:
    expect: 终点 = 用户布局：右栏目标为收起时跳过右展开动作，island 仍瞥一眼窄轨。不覆盖用户折叠偏好。
  ac-2:
    expect: 任意输入跳过：序列期间任一键盘／指针输入立即落到终态，动画可中止。窗口控制钮全程可用。
  ac-3:
    expect: 真实就绪驱动：卡片弹起由类型列表加载完成事件触发，不按固定时间轴造假等待。热启动快到无感时压缩中间帧。
  ac-4:
    expect: 右轨常驻：展开／收起全程图标轨贴窗口右缘不位移，仅面板宽度过渡。
  ac-5:
    expect: 唤醒为第一幕：t=0 起只有 island 动，充能→热身横线→裂眼自检完成后才轮到内容入场。
  ac-6:
    expect: 横带顺序：顶部（字标+工具组同时）先于底部，底部先于左／右展开。品牌字标不与左栏绑定、工具组不与右栏绑定。
  ac-7:
    expect: "`prefers-reduced-motion` 直接呈现终态，不播编排。"
---
# 启动时依次呈现工作台

启动动效遵循界面加载顺序。避免重复进场、主题闪烁和动画阻塞操作。
