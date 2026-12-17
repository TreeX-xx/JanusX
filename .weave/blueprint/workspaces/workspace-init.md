---
id: blueprint-workspaces-workspace-init
role: requirement
state: confirmed
progress:
  stage: done
  summary: 可在指定工作树读取蓝图，为空项目建立文档入口，切换后恢复对应内容。
sources:
  - path: .weave/blueprint/documents/assets/requirements-373a503e.md
    at: 工作树切换与空目录初始化 · 旧版勾选 8/8
    sha256: 67e07e25c4014c1eb30cfe7b739adf663c84a4059da9641ad902bb9187339e34
inputs:
  - tests/unit/blueprint-workspace-init.test.ts
checks:
  ac-1:
    expect: 未初始化、已初始化但空、仅无效 Note 分别展示原因与初始化、起草或修复入口。
  ac-2:
    expect: 初始化仅新增最小文件集、幂等且有受保护的撤销，已有 `harness.json` 不覆盖，`foreign` 状态需额外确认。
  ac-3:
    expect: 初始化模板为 draft。起草入口发送只读提案请求，要求逐条确认后保存 draft、验收项未勾选，入口不直接写入生成内容。
  ac-4:
    expect: 无投影时由 `BlueprintWorkspaceSetup` 保留工作区名称、简明状态与操作出口。加载和正常状态不展开技术诊断，故障详情默认折叠并可主动查看。
  ac-5:
    expect: 两个切换器的数据源均为工作区列表，无投影时可选，选择同步活动工作区并加载其投影或空态。
  ac-6:
    expect: 状态表以工作区 ID 存储 ok/empty/not-found/foreign/invalid/error，当前项按 ID 判定。旧请求不得覆盖新选择。
  ac-7:
    expect: 空态和预览使用主题字体与控件层级。没有可用图谱时隐藏画布工具，窄窗口仍能预览、确认和取消初始化。
  ac-8:
    expect: 未初始化工作区的右侧对话不查询 Note 修改历史。初始化后自动加载。历史错误使用小字号的可恢复提示，具体诊断默认折叠，旧工作区请求不得污染当前对话。
---
# 工作树切换与空目录初始化

工作区状态与当前实际根目录绑定。切换时停止旧请求并保留各根的独立状态。空目录需要用户预览确认后才能初始化，扫描失败不能被当作空目录。
