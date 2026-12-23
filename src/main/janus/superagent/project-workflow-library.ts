import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { validateWorkflowGraph, workflowPlanSchema } from '@janus-agent/janus-agent/superagent/workflow-store'
import { SerialQueue } from '../../lib/atomic-file'
import { identity } from './schema'
import { hashText, writeRecordAtomic } from './persistence'
import type { ProjectWorkflowDefinition, ProjectWorkflowSummary } from '../../../shared/project-workflow'
import type { SuperAgentWorkflow } from '../../../shared/superagent-workflow'

const fields = z.object({
  name: workflowPlanSchema.shape.title, nodes: workflowPlanSchema.shape.nodes,
  description: z.string().trim().max(2000).optional(),
  decisions: workflowPlanSchema.shape.decisions, weaveRefs: workflowPlanSchema.shape.weaveRefs,
  maxRepairRounds: workflowPlanSchema.shape.maxRepairRounds,
}).strict()
export const saveProjectWorkflow = fields.extend({
  inputId: z.string().uuid(), id: z.string().uuid().optional(), expectedVersion: z.number().int().positive().optional(),
  sourceWorkflowId: z.string().uuid().optional(), maxRepairRounds: workflowPlanSchema.shape.maxRepairRounds.removeDefault().optional(),
}).strict()
export const deleteProjectWorkflow = z.object({ inputId: z.string().uuid(), id: z.string().uuid(),
  expectedVersion: z.number().int().positive(), name: workflowPlanSchema.shape.title }).strict()
const editor = { workspaceId: identity, eventId: z.string().uuid() }
export const editorSave = saveProjectWorkflow.omit({ inputId: true }).extend(editor).strict()
export const editorDelete = deleteProjectWorkflow.omit({ inputId: true }).extend(editor).strict()
const version = fields.extend({ id: z.string().uuid(), version: z.number().int().positive(), inputId: z.string().uuid(),
  sourceWorkflowId: z.string().uuid().optional(), sourceHash: z.string().optional() }).strict()
const document = z.object({ format: z.literal(1), workspaceId: identity, versions: z.array(version),
  deletions: z.array(deleteProjectWorkflow).default([]) }).strict()
export const normalizedName = (name: string) => name.trim().normalize('NFKC').toLowerCase()

function currentVersions(data: z.infer<typeof document>) {
  const rows = new Map(data.versions.map(row => [row.id, row]))
  for (const row of data.deletions) rows.delete(row.id)
  return rows
}

/** Project only declared rules, never dispatch state, reports, choices or resolved knowledge. */
function definition(row: z.infer<typeof version>): ProjectWorkflowDefinition {
  return { id: row.id, version: row.version, ...fields.strip().parse(row) }
}

export function preserveSource(args: z.infer<typeof saveProjectWorkflow>, flow?: SuperAgentWorkflow) {
  if (args.id) throw new Error('Saving a run creates a new definition')
  if (!flow || flow.id !== args.sourceWorkflowId) throw new Error('Source run not found in this project')
  if (flow.unsupportedDecision) throw new Error(flow.diagnostic)
  if (flow.nodes.length !== args.nodes.length) throw new Error('Preserve all source steps')
  const originals = [flow.id, flow.sourceInputId, flow.authorizationInputId,
    ...flow.nodes.map(node => node.workId), ...flow.history.flatMap(row => [row.reportId, row.summary]),
    ...(flow.knowledge ?? []).map(row => row.text)]
  const text = [args.description, ...args.nodes.flatMap(node => [node.title, node.goal, node.label])]
  if (text.some(value => value && (value === flow.goal || flow.goal.length >= 4 && value.includes(flow.goal)
    || originals.some(original => original && original.length >= 8 && value.includes(original))))) {
    throw new Error('Remove run-specific goals, reports and identities from reusable responsibilities')
  }
  args.nodes.forEach((node, index) => {
    const source = flow.nodes[index]
    if (node.key !== source.key || node.role !== source.role || node.dependencies.length !== source.dependencies.length
      || node.dependencies.some(key => !source.dependencies.includes(key)) || node.workerBackend && node.workerBackend !== source.workerBackend) {
      throw new Error('Preserve source step keys, roles, engines and dependencies')
    }
    node.workerBackend = source.workerBackend
  })
  args.maxRepairRounds = flow.maxRepairRounds
  args.decisions = flow.decisions
  args.weaveRefs = flow.weaveRefs
}

export class ProjectWorkflowLibrary {
  private readonly queue = new SerialQueue()
  private readonly listeners = new Set<(workspaceId: string) => void>()
  constructor(private readonly directory: string) {}

  subscribe(listener: (workspaceId: string) => void) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private path(workspaceId: string) {
    return join(this.directory, 'project-workflows', hashText(identity.parse(workspaceId)) + '.json')
  }
  private async load(workspaceId: string): Promise<z.infer<typeof document>> {
    let raw: string
    try { raw = await readFile(this.path(workspaceId), 'utf8') }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { format: 1, workspaceId, versions: [], deletions: [] }
      throw error
    }
    const data = document.parse(JSON.parse(raw))
    if (data.workspaceId !== workspaceId) throw new Error('Project workflow workspace mismatch')
    return data
  }
  async intentCatalog(workspaceId: string) {
    const data = await this.load(workspaceId)
    const rows = [...currentVersions(data).values()].sort((a, b) => a.name.localeCompare(b.name))
      .map(({ id, name, version, description, nodes, decisions }) =>
        ({ id, name, version, description, steps: nodes.length, hasDecision: Boolean(decisions?.length) }))
    // Old names may only prevent a fallback dispatch. Never offer their definitions as candidates.
    const retired = new Set(data.versions.map(row => normalizedName(row.name)))
    for (const row of rows) retired.delete(normalizedName(row.name))
    return { rows, retired }
  }
  async list(workspaceId: string, query = ''): Promise<ProjectWorkflowSummary[]> {
    const term = normalizedName(query)
    const { rows } = await this.intentCatalog(workspaceId)
    return rows.filter(row => normalizedName(row.name).includes(term))
  }
  async read(workspaceId: string, id: string, revision?: number): Promise<ProjectWorkflowDefinition> {
    z.string().uuid().parse(id)
    if (revision !== undefined) z.number().int().positive().parse(revision)
    const data = await this.load(workspaceId)
    const row = revision === undefined ? currentVersions(data).get(id) : data.versions.find(row => row.id === id && row.version === revision)
    if (!row) throw new Error('Project workflow or version not found')
    return definition(row)
  }
  save(workspaceId: string, value: z.input<typeof saveProjectWorkflow>, assertActive: () => void) {
    const args = saveProjectWorkflow.parse(value)
    return this.queue.run(async () => {
      const data = await this.load(workspaceId)
      const latest = currentVersions(data)
      const current = args.id ? latest.get(args.id) : undefined
      const base = data.versions.find(row => row.id === args.id && row.version === args.expectedVersion)
      const body = fields.parse({ name: args.name, nodes: args.nodes, maxRepairRounds: args.maxRepairRounds ?? base?.maxRepairRounds,
        description: args.description ?? base?.description, decisions: args.decisions ?? base?.decisions, weaveRefs: args.weaveRefs ?? base?.weaveRefs })
      validateWorkflowGraph(body.nodes, body)
      const name = normalizedName(body.name)
      const previous = data.versions.find(row => row.inputId === args.inputId)
      const sourceHash = args.sourceWorkflowId && hashText(args.sourceWorkflowId)
      assertActive()
      if (data.deletions.some(row => row.inputId === args.inputId)) throw new Error('This input already deleted a project workflow')
      if (previous) {
        if ((args.id ?? previous.id) !== previous.id || (args.expectedVersion ?? 0) + 1 !== previous.version
          || sourceHash !== (previous.sourceHash ?? (previous.sourceWorkflowId && hashText(previous.sourceWorkflowId)))
          || JSON.stringify(body) !== JSON.stringify(fields.strip().parse(previous))) {
          throw new Error('This input already saved different project workflow rules')
        }
        return { id: previous.id, version: previous.version, ...body }
      }
      if (args.id && !current || current?.version !== args.expectedVersion) {
        throw new Error('Project workflow changed; read the latest version before saving')
      }
      if ([...latest.values()].some(row => row.id !== args.id && normalizedName(row.name) === name)) throw new Error('A project workflow already has this name')
      const saved = { id: current?.id ?? randomUUID(), version: (current?.version ?? 0) + 1, ...body }
      data.versions.push({ ...saved, inputId: args.inputId, sourceHash })
      await this.commit(data)
      return saved
    })
  }
  delete(workspaceId: string, value: z.input<typeof deleteProjectWorkflow>, assertActive: () => void) {
    const args = deleteProjectWorkflow.parse(value)
    return this.queue.run(async () => {
      const data = await this.load(workspaceId)
      assertActive()
      const prior = data.deletions.find(row => row.inputId === args.inputId)
      if (prior && JSON.stringify(prior) === JSON.stringify(args)) return
      if (prior || data.versions.some(row => row.inputId === args.inputId)) throw new Error('This input already changed a project workflow')
      const current = currentVersions(data).get(args.id)
      if (current?.version !== args.expectedVersion || current.name !== args.name) throw new Error('Project workflow changed or was deleted. Select it again.')
      data.deletions.push(args)
      await this.commit(data)
    })
  }
  private async commit(data: z.infer<typeof document>) {
    await writeRecordAtomic(this.path(data.workspaceId), JSON.stringify(data))
    for (const notify of this.listeners) notify(data.workspaceId)
  }
}
