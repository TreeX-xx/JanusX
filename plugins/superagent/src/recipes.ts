// weave:agent-superagent-independence
// Plain data only. The host binds every step to the user's selected project,
// supplies the instruction and requires a review before any Worker may start.
export const recipes = [{
  id: 'fix-and-review',
  action: 'fix',
  label: { 'zh-CN': '修复并复核', en: 'Fix and review' },
  description: {
    'zh-CN': '在当前项目新建修复任务，交付后由另一项工作核对修复结果。两步都会在执行前展示。',
    en: 'Create a fix in the current project, then start a separate review after delivery. Preview both steps before running.',
  },
  followups: [{
    title: { 'zh-CN': '复核修复结果', en: 'Review the fix' },
    goal: {
      'zh-CN': '请独立核对当前代码是否解决了以下问题，检查相关测试和回归风险。只汇报证据、未验证项和剩余问题，不修改文件。',
      en: 'Independently check the current code against the request below. Inspect the relevant tests and regression risks. Report evidence, gaps and remaining issues without editing files.',
    },
  }],
}]
