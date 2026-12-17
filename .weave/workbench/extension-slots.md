---
id: workbench-extension-slots
role: requirement
state: draft
progress:
  stage: active
  summary: 已有扩展注册表和右侧栏、Island 入口，辅助视图接入与扩展示例仍需补齐。
sources:
  - path: .weave/blueprint/documents/assets/requirements-373a503e.md
    at: 明确 Island 与右侧栏的扩展位置 · 旧版勾选 0/4
    sha256: 67e07e25c4014c1eb30cfe7b739adf663c84a4059da9641ad902bb9187339e34
inputs:
  - src/renderer/src/extensions/registry.ts
  - src/renderer/src/extensions/builtins.tsx
  - src/renderer/src/extensions/plugin-island.tsx
  - tests/e2e/builtin-extensions.spec.ts
checks:
  ac-1:
    expect: One new right-side tab ships as a single contribution file plus one register line with no container diff.
  ac-2:
    expect: Existing tools, views, and auxiliaries show zero behavior regression in order, icons, shortcuts, persistence, error isolation, and keep-alive semantics.
  ac-3:
    expect: All three previously unwired auxiliary types land wired or documented-empty.
  ac-4:
    expect: The README example yields a working tab within 30 minutes for a newcomer.
---
# 明确 Island 与右侧栏的扩展位置

区分运行中的轻量反馈与完整工具页面，规定扩展入口、选中行为和关闭后的界面归属。
