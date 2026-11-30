import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { validateWorkflowGraph, workflowPlanSchema } from '@janus-agent/janus-agent/superagent/workflow-store'
import { SerialQueue } from '../../lib/atomic-file'
import { identity } from './schema'
import { hashText, writeRecordAtomic } from './persistence'
import type { ProjectWorkflowDefinition, ProjectWorkflowSummary } from '../../../shared/project-workflow'

const fields = z.object({
  name: workflowPlanSchema.shape.title, nodes: workflowPlanSchema.shape.nodes,
  maxRepairRounds: workflowPlanSchema.shape.maxRepairRounds,
}).strict()
export const saveProjectWorkflow = fields.extend({
  inputId: z.string().uuid(), id: z.string().uuid().optional(), expectedVersion: z.number().int().positive().optional(),
  sourceWorkflowId: z.string().uuid().optional(), maxRepairRounds: workflowPlanSchema.shape.maxRepairRounds.removeDefault().optional(),
}).strict()
const version = fields.extend({ id: z.string().uuid(), version: z.number().int().positive(), inputId: z.string().uuid() }).strict()
const document = z.object({ format: z.literal(1), workspaceId: identity, versions: z.array(version) }).strict()
const normalizedName = (name: string) => name.trim().normalize('NFKC').toLowerCase()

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
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { format: 1, workspaceId, versions: [] }
      throw error
    }
    const data = document.parse(JSON.parse(raw))
    if (data.workspaceId !== workspaceId) throw new Error('Project workflow workspace mismatch')
    return data
  }
  async list(workspaceId: string, query = ''): Promise<ProjectWorkflowSummary[]> {
    const current = new Map<string, ProjectWorkflowSummary>()
    for (const { id, name, version } of (await this.load(workspaceId)).versions) current.set(id, { id, name, version })
    const term = normalizedName(query)
    return [...current.values()].filter(row => normalizedName(row.name).includes(term)).sort((a, b) => a.name.localeCompare(b.name))
  }
  async read(workspaceId: string, id: string, revision?: number): Promise<ProjectWorkflowDefinition> {
    z.string().uuid().parse(id)
    if (revision !== undefined) z.number().int().positive().parse(revision)
    const rows = (await this.load(workspaceId)).versions
    const row = rows.filter(row => row.id === id && (revision === undefined || revision === row.version)).at(-1)
    if (!row) throw new Error('Project workflow or version not found')
    return { id: row.id, version: row.version, name: row.name, nodes: row.nodes, maxRepairRounds: row.maxRepairRounds }
  }
  save(workspaceId: string, value: z.input<typeof saveProjectWorkflow>, assertActive: () => void) {
    const args = saveProjectWorkflow.parse(value)
    validateWorkflowGraph(args.nodes)
    return this.queue.run(async () => {
      const data = await this.load(workspaceId)
      const latest = new Map(data.versions.map(row => [row.id, row]))
      const current = args.id ? latest.get(args.id) : undefined
      const base = data.versions.find(row => row.id === args.id && row.version === args.expectedVersion)
      const body = fields.parse({ name: args.name, nodes: args.nodes, maxRepairRounds: args.maxRepairRounds ?? base?.maxRepairRounds })
      const name = normalizedName(body.name)
      const previous = data.versions.find(row => row.inputId === args.inputId && (args.id ? row.id === args.id : row.version === 1))
      assertActive()
      if (previous) {
        const savedRules = { name: previous.name, nodes: previous.nodes, maxRepairRounds: previous.maxRepairRounds }
        if ((args.expectedVersion ?? 0) + 1 !== previous.version || JSON.stringify(body) !== JSON.stringify(savedRules)) {
          throw new Error('This input already saved different project workflow rules')
        }
        return { id: previous.id, version: previous.version, ...body }
      }
      if (args.id && !current || current?.version !== args.expectedVersion) {
        throw new Error('Project workflow changed; read the latest version before saving')
      }
      if ([...latest.values()].some(row => row.id !== args.id && normalizedName(row.name) === name)) throw new Error('A project workflow already has this name')
      const saved = { id: current?.id ?? randomUUID(), version: (current?.version ?? 0) + 1, ...body }
      data.versions.push({ ...saved, inputId: args.inputId })
      await writeRecordAtomic(this.path(workspaceId), JSON.stringify(data))
      for (const notify of this.listeners) notify(workspaceId)
      return saved
    })
  }
}
