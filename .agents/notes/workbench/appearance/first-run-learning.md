---
{
  "schema": "harness-note/2",
  "id": "e640915e-10a0-4cf4-9bf6-9ee698302172",
  "kind": "note",
  "lifecycle": "accepted",
  "created": "2026-10-18",
  "updated": "2026-12-16T08:30:45.083Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/bfd52f81-2c75-4d56-b1d1-79e193d2c6c4",
  "codeRefs": [
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/components/onboarding/OnboardingHost.tsx",
      "symbol": "OnboardingHost",
      "role": "entry"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/components/onboarding/IntroTour.tsx",
      "symbol": "IntroTour",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/stores/onboarding.ts",
      "symbol": "useOnboardingStore",
      "role": "implementation"
    },
    {
      "repoId": "972afef3-2fc7-49de-a3ee-7e041225d28c",
      "path": "src/renderer/src/features/onboarding/model.ts",
      "symbol": "isIntroStepSatisfied",
      "role": "implementation"
    }
  ]
}
---

# 首次入门与再次学习

## 入口与课程范围

首次入门依次练习打开工作区、启动第一个会话、分屏、预览文件和打开会话历史。使用本地文件夹与普通 Shell 即可走完流程，无需配置模型或安装外部 AI CLI。学习中心另设「进阶指南」，简要介绍对话视图、工作树、Janus 与 SuperAgent、工具箱和自动化。进阶内容供随时查阅，不参与实操计数。

工作区初始化成功、创新功能开关加载完成且团队登录或组织选择未占用界面后，用户可以主动打开「帮助与学习」。新窗口直接进入工作台。无项目且没有学习记录时，首次点击打开欢迎页。已有项目或学习记录时打开学习中心。空工作区和设置共用该入口，支持继续、从头开始和再学一次。标题栏不常驻学习按钮，退出后可从设置续学。

设置中的学习入口固定在左侧底部。菜单占满其余高度并独立滚动，品牌与底部入口不参与收缩。底部通过细分隔线与菜单区分，入口与导航一致，行高 36px，书本图标 16px，文字 13px，右侧显示进入箭头。空工作区沿用紧凑入口。宽度不超过 720px 时，设置改用横向导航，学习入口固定于导航右端，菜单可横向滚动。点击入口关闭设置并打开学习中心。

## 实操与状态

学习中心使用工作台主题、共享按钮和滚动区域。课程列表显示当前步骤、已验证和跳过的结果。矮窗口中列表独立滚动，底部操作保持可见。开始或恢复练习时先切回工作区。途中进入历史页可以点「返回工作区」，打开设置、运行配置、会话详情或阻塞对话框时暂时隐藏卡片。原生浏览器视图沿用遮挡租约，隐藏或退出导引时释放。

`IntroTour` 在工作台上显示可收起的非模态卡片。目标细框不截获指针，`useTourAnchor` 按可见性优先标记实际表单、会话或文件树，并随 DOM、滚动、尺寸和布局过渡更新。分屏时卡片留出左侧会话行，拖动期间淡出并允许落点穿过。文件步骤让出右侧面板。居中表单两侧都放不下卡片时，改在表单下方横排。

1. 选择工作区复用 `chooseAndCreateWorkspace` 和 `activateWorkspaceScope`，可使用 Local 或已配置的远程环境。新项目在激活后按当前路径加载文件树，防止切换项目清空刚加载的树。缺少活动项目时可回到选择步骤。
2. 启动会话和分屏练习复用「新建会话」的内嵌或紧凑表单。练习优先选可见的默认 Shell，用户仍可切换项目、分支、引擎和支持的视图。练习启动不改写平时记住的引擎和视图。仅当前工作区和工作树内取得有效 pid 且未报错的会话计入进度。嵌套工作树按最具体的目录归属，远程路径保留大小写。
3. 分屏可拖动会话，或用键盘、鼠标触发「并排显示」。已有两个窗格时优先选中各自的会话。只有两个合格会话分别为不同窗格的活动标签时才通过，空窗格与隐藏标签不计入。
4. 双击文件默认在工作台预览，已有独立文件窗口时在该窗口打开。内嵌预览成功后收起未固定的文件面板。独立编辑器读取成功、切换有效标签或重开当前标签时发送 `editor-window:viewed`，主进程只转发已注册窗口的事件。只接受属于当前工作树且成功读取的文件，读取失败与不支持预览的二进制文件不算完成。导引只在挂载期间监听，不持久化路径或内容。
5. 会话历史页显示后即可结束练习。首次只用 Shell 的用户可能还没有历史对话，因此不要求打开或续接具体记录。结束或跳过这一步时关闭已打开的历史页，保留用户的项目、会话和布局。

## 持久化与取舍

`janusx:learning:v1` 保存在当前应用配置的 localStorage，包含介绍标记和入门进度。开关、折叠状态和目标位置不持久化。退出或重启后不强制弹出，用户继续学习时重新检查真实操作条件。重学不会自动创建会话或恢复旧布局。

完成操作后由用户确认下一步。已验证与跳过分开记录，新一轮五步全部验证后才写入首次完成时间，重学保留此前的完成记录。兼容旧版四步记录，原来已走到文件步骤并结束的用户仍保留当时的结果，可以单独「补学会话历史」，无需重建会话。未结束的记录从原步骤继续。损坏或未知版本回退到默认状态，存储不可用时仍可在当前窗口练习。

## 验证

`tests/unit/onboarding.test.ts` 覆盖首次进入、续学、重学、跳过、旧记录补学、存储异常、分屏有效性和工作树归属。与编辑器事件转发、窗口、标签、IPC 合约、窗格和文件树相关单测合计 8 个文件、68 项通过。

`tests/e2e/onboarding.spec.ts` 的 10 项浏览器回归通过。测试覆盖右侧拖放穿过卡片、键盘分屏、分支切换、历史页进入与返回、补学、独立文件窗口、失败重试、进度恢复、团队入口、800×480 明暗主题、键盘焦点和遮挡租约释放。另有 5 项新建会话和 19 项设置布局回归通过，包含横向导航和底部学习入口。设置页两项通知测试在改动前的独立副本上同样等待「启用远程提醒」复选框超时。

macOS 上构建 Electron 后运行 `tests/e2e/desktop-smoke.spec.ts` 的首次学习与会话启动两项测试通过。首次学习用隔离配置和临时项目，在 1100×600 下仅替换系统目录选择框，启动两个真实 Shell、拖拽分屏、内嵌预览 README 并完成会话历史。检查 Playwright 输出中的 `learning-split.png`、`learning-preview.png` 和 `learning-complete.png`。未在 Windows、WSL、SSH 或分发安装包上实测。

`npm run typecheck:strict-unused`、`npm run i18n:check` 和本次修改范围的 UI 控件检查通过。全库控件检查仍命中原有的 `JanusPetRequest.tsx` 原生按钮，所涉渲染代码 ESLint 有两条既有的 `FileExplorerTool.tsx` Hook 依赖警告。

## Settings discoverability

The bottom-left sidebar button shows a small X and a localized Settings label. Hover, keyboard focus and the open state turn the X into two horizontal strokes. Collapsing the sidebar keeps the same button and accessible name. Cmd/Ctrl+, also opens embedded settings. Help & learning remains at the bottom of the settings navigation. Update actions are available in the titlebar.
