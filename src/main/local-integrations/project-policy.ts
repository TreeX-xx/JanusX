// weave:workbench-skills-mcp — local policy only narrows the host's existing permissions.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { allowsIntegration, INTEGRATION_MODES, type IntegrationPolicy, type IntegrationRuleChange } from '../../shared/local-integrations'
import { parseRunWorktreeId } from '../../shared/run-config-target'
import { SerialQueue, writeFileAtomic } from '../lib/atomic-file'
import { IntegrationError } from './config'

const digest = (text: string) => createHash('sha256').update(text).digest('hex')
export const janusServerId = (name: string) => 'janus:mcp:' + digest(name)
export const pluginSkillId = (plugin: string, skill: string) => 'plugin:' + plugin + ':' + skill
export const ruleSchema = z.object({
  mode: z.enum(INTEGRATION_MODES), ids: z.array(z.string().min(1).max(320)).max(10000),
}).strict().refine(rule => (!rule.ids.length || rule.mode !== 'inherit') && new Set(rule.ids).size === rule.ids.length)
const schema = z.object({ skill: ruleSchema, mcp: ruleSchema }).strict()
const inherit: IntegrationPolicy = { skill: { mode: 'inherit', ids: [] }, mcp: { mode: 'inherit', ids: [] }, revision: digest('') }

export class IntegrationPolicyStore {
  private readonly queue = new SerialQueue()
  private readonly cache = new Map<string, IntegrationPolicy>()
  constructor(private readonly directory: string) {}

  read(workspaceId: string): IntegrationPolicy {
    const id = parseRunWorktreeId(workspaceId)?.workspaceId ?? workspaceId
    const cached = this.cache.get(id)
    if (cached) return cached
    let result = inherit
    try {
      const raw = readFileSync(join(this.directory, digest(id) + '.json'), 'utf8')
      result = { ...schema.parse(JSON.parse(raw)), revision: digest(raw) }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new IntegrationError('invalid-config')
    }
    this.cache.set(id, result)
    return result
  }

  save(id: string, change: IntegrationRuleChange, candidates: Set<string>): Promise<IntegrationPolicy> {
    return this.queue.run(async () => {
      const { kind, expectedRevision } = change
      this.cache.delete(id)
      const previous = this.read(id)
      if (previous.revision !== expectedRevision) throw new IntegrationError('changed')
      const rule = ruleSchema.parse(change.rule)
      const existing = new Set(previous[kind].ids)
      if (rule.ids.some(key => !candidates.has(key) && !(previous[kind].mode === rule.mode && existing.has(key)))) throw new IntegrationError('entry-missing')
      const rules = { skill: previous.skill, mcp: previous.mcp, [kind]: rule }
      const raw = JSON.stringify(rules)
      await writeFileAtomic(join(this.directory, digest(id) + '.json'), raw)
      const updated = { ...rules, revision: digest(raw) }
      this.cache.set(id, updated)
      return updated
    })
  }
}

let active: IntegrationPolicyStore | undefined
export function installIntegrationPolicies(directory: string) {
  active = new IntegrationPolicyStore(directory)
  return active
}
export function projectAllowsSkill(workspaceId: string, plugin: string, skill: string) {
  return !active || allowsIntegration(active.read(workspaceId).skill, pluginSkillId(plugin, skill))
}
export function projectAllowsServer(workspaceId: string, name: string) {
  return !active || allowsIntegration(active.read(workspaceId).mcp, janusServerId(name))
}
