import type { TFunction } from 'i18next'
import type { ProjectWorkflowDefinition, ProjectWorkflowRules } from '../../../../shared/project-workflow'
import type { SuperAgentWorkflow, SuperAgentWorkflowNodePlan, WorkflowDecision } from '../../../../shared/superagent-workflow'

type Node = SuperAgentWorkflowNodePlan
export type WorkflowForm = ProjectWorkflowRules & { id?: string; version?: number; sourceWorkflowId?: string }

export function workflowForm(t: TFunction, source?: SuperAgentWorkflow, definition?: ProjectWorkflowDefinition): WorkflowForm {
  if (definition && !source) return { ...definition }
  const build = t('orchestration.build'), verify = t('orchestration.verify')
  if (!source) return { name: '', description: '', maxRepairRounds: 1, nodes: [
    { key: 'develop', role: 'develop', label: build, title: build, goal: t('orchestration.buildGoal'), dependencies: [], workerBackend: 'claude' },
    { key: 'verify', role: 'test', label: verify, title: verify, goal: t('orchestration.verifyGoal'), dependencies: ['develop'], workerBackend: 'codex' },
  ] }
  const reusableText = (value: string | undefined, fallback: string) =>
    !value || source.goal && value.includes(source.goal) ? fallback : value
  return {
    name: '', sourceWorkflowId: source.id, maxRepairRounds: source.maxRepairRounds, description: reusableText(definition?.description, ''),
    decisions: source.decisions, weaveRefs: source.weaveRefs,
    nodes: source.nodes.map(({ key, role, workerBackend, dependencies, label }) => {
      const reusable = definition?.nodes.find(row => row.key === key)
      const safe = reusableText(label, t('orchestration.' + role))
      const proposal = source.decisions?.some(gate => gate.options.some(option => option.sourceKey === key))
      const goal = role === 'develop' ? t('orchestration.buildGoal') : role === 'test' ? t('orchestration.verifyGoal')
        : proposal ? t('orchestration.proposalGoal', { direction: safe }) : t('orchestration.otherGoal', { name: safe })
      return { key, role, dependencies, workerBackend, label: reusableText(reusable?.label, safe), title: reusableText(reusable?.title, safe), goal: reusableText(reusable?.goal, goal) }
    }),
  }
}

export function defaultGate(t: TFunction, target: Node): WorkflowDecision {
  return { key: 'choice-' + crypto.randomUUID(), targets: [target.key], question: t('orchestration.choiceQuestion'),
    options: [t('orchestration.optionA'), t('orchestration.optionB')].map((label, i) => ({
      key: i ? 'b' : 'a', sourceKey: target.dependencies[i] ?? target.dependencies[0], label,
    })) }
}

export function simpleLayout(form: WorkflowForm) {
  const [dev, test] = form.nodes.slice(-2)
  if (form.sourceWorkflowId || dev?.role !== 'develop' || test?.role !== 'test' || test.dependencies.join() !== dev.key) return false
  if (form.nodes.length === 2) return !dev.dependencies.length && !form.decisions?.length
  const [a, b] = form.nodes
  const gate = form.decisions?.[0]
  return form.nodes.length === 4 && form.decisions?.length === 1 && gate?.targets.join() === dev.key && gate.options.length === 2
    && gate.options[0].sourceKey === a.key && gate.options[1].sourceKey === b.key && a.role === 'other' && b.role === 'other'
    && !a.dependencies.length && !b.dependencies.length && dev.dependencies.join() === [a.key, b.key].join()
}

export function withProposals(t: TFunction, form: WorkflowForm, enabled: boolean, previous?: WorkflowForm): WorkflowForm {
  if (!simpleLayout(form) || !!form.decisions?.length === enabled) return form
  const [dev, test] = form.nodes.slice(-2)
  const proposals: Node[] = enabled ? previous?.nodes.slice(0, 2) ?? ['A', 'B'].map((letter, index) => {
    const label = t('orchestration.proposal', { key: letter })
    return { label, title: label, role: 'other', key: 'proposal-' + letter + '-' + crypto.randomUUID(), dependencies: [],
      workerBackend: index ? 'codex' : 'claude', goal: t(index ? 'orchestration.altProposal' : 'orchestration.firstProposal') }
  }) : []
  const build = { ...dev, dependencies: proposals.map(row => row.key) }
  return { ...form, nodes: [...proposals, build, test], decisions: enabled ? previous?.decisions ?? [defaultGate(t, build)] : [] }
}

export function applyDescription(t: TFunction, form: WorkflowForm) {
  if (!simpleLayout(form) || !form.description?.trim()) return
  const text = form.description
  const choices = /两(?:版|份|套|个方案)|等我选|各出一|two (?:options|designs|proposals)/i.test(text)
  const repair = /返修|修复|repair|retry/i.test(text)
  const next = withProposals(t, form, choices || !!form.decisions?.length && !/直接开发|不用选|跳过选择|no (?:choice|proposal)/i.test(text))
  let recognized = choices || repair || next !== form
  const nodes = next.nodes.map(node => {
    const term = node.role === 'develop' ? '(?:开发|实现|build|develop)' : '(?:验收|测试|检查|verify|test|check)'
    if (node.role === 'other') return node
    const before = new RegExp('(codex|claude)(?: code)?[ 负责来做进行独立]{0,6}' + term, 'i').exec(text)
    const after = new RegExp(term + '[ 交给使用由是]{0,6}(codex|claude)', 'i').exec(text)
    const backend = (before ?? after)?.[1].toLowerCase()
    if (backend !== 'codex' && backend !== 'claude') return node
    recognized = true
    return { ...node, workerBackend: backend as Node['workerBackend'] }
  })
  return recognized ? { ...next, nodes, maxRepairRounds: !repair ? form.maxRepairRounds
    : /(?:不|无|禁止|取消|无需)(?:再|自动)?返修|no (?:repair|retr)/i.test(text) ? 0 : 1 } : undefined
}

export function parseReferences(value: string) {
  return [...new Set(value.split(/[\s,，;；·]+/).filter(Boolean).map(ref => ref.startsWith('weave:') ? ref : 'weave:' + ref))]
}

export function validateForm(form: WorkflowForm, required: boolean) {
  if (!form.name.trim() || form.nodes.some(row => !row.label.trim() || !row.goal.trim())) return 'invalid'
  if (required && (!form.weaveRefs?.length || form.weaveRefs.length > 12
    || form.weaveRefs.some(ref => !/^weave:[a-zA-Z0-9][a-zA-Z0-9._-]*(?:#[a-zA-Z0-9][a-zA-Z0-9._-]*)?$/.test(ref)))) return 'weaveError'
  for (const gate of form.decisions ?? []) {
    if (!gate.question.trim() || !gate.targets.length || gate.options.some(row => !row.label.trim())
      || new Set(gate.options.map(row => row.label.trim())).size !== gate.options.length
      || gate.targets.some(key => gate.options.some(option => !form.nodes.find(row => row.key === key)?.dependencies.includes(option.sourceKey))))
      return 'invalidDecision'
  }
}

export function possibleDependencies(nodes: Node[], key: string) {
  const blocked = new Set([key])
  for (const parent of blocked) for (const node of nodes) if (node.dependencies.includes(parent)) blocked.add(node.key)
  return nodes.filter(row => !blocked.has(row.key))
}
