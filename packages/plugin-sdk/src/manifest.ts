import { z } from 'zod'
import semver from 'semver'
import { parseTree, type Node as JsonNode, type ParseError } from 'jsonc-parser'
import { PluginError } from './errors.js'
import { isSensitivePluginPath, validatePluginPath } from './paths.js'
import { isReservedPluginKeybinding, normalizePluginKeybinding } from './keybindings.js'
import { pluginViewerSchema } from './documents.js'
import { pluginSettingSchema, pluginSettingMigrationSchema, isPluginSettingValue } from './configuration.js'
import { networkOriginSchema, pluginTaskSchema, pluginPublicEventSchema, pluginPublicServiceSchema, pluginConsumptionSchema, pluginCredentialSchema, matchesPluginMessage } from './background.js'
import { pluginSkillSchema, pluginWorkflowSchema } from './agent.js'
import { pluginContextProviderSchema } from './context.js'
import { pluginThemeSchema } from './themes.js'

export const PLUGIN_API_VERSION = '1.0.0'
/** Implemented host features; old hosts reject unknown required capabilities. */
export const PLUGIN_CAPABILITIES = [
  'workbench.automations.v1', 'workbench.repository.v1',
  'views.workspace', 'views.multiple', 'views.right', 'commands.openView', 'menus.toolbox', 'menus.workspace-add',
  'keybindings.local', 'context.project', 'files.readText', 'files.listDirectory', 'storage.kv', 'storage.watch', 'ui.toast',
  'views.workbench', 'views.workbench.frame', 'views.workbench.worktrees', 'views.workbench.rebind', 'views.settings', 'views.island', 'views.window', 'themes.palette', 'island.status',
  'runtime.native', 'agent.personal-memory.v1', 'agent.superagent.v1', 'desktop.native', 'desktop.containers', 'models.agent.progress', 'workspace.handoff',
  'documents.viewers', 'documents.readText', 'documents.applyEdit', 'documents.draft',
  'configuration.settings', 'configuration.open', 'configuration.migrations', 'configuration.customViews',
  'agent.roundtable.v1', 'tasks.declarative', 'tasks.inputBindings', 'network.fetch', 'credentials.use', 'events.public', 'services.public', 'agent.services', 'agent.workflows', 'models.generate', 'agent.skills', 'agent.context',
] as const
export const PLUGIN_PERMISSION_NAMES = ['tools.automations', 'tools.repository', 'workspace.directories.list', 'workspace.context.read', 'workspace.files.read', 'roundtable.run', 'roundtable.attachments.read', 'plugin.storage', 'ui.views.open', 'ui.workspace', 'ui.toast', 'ui.island', 'documents.read', 'documents.edit', 'documents.draft', 'configuration.read', 'configuration.propose', 'tasks.run', 'network.fetch', 'credentials.use', 'events.public', 'services.public', 'agent.services', 'models.generate', 'agent.skills', 'agent.context', 'ui.windows', 'ui.themes', 'memory.personal', 'runtime.native'] as const
const identifier = (min: number, max: number) => z.string().min(min).max(max).regex(/^[a-z][a-z0-9.-]*$/).refine((value) => !value.endsWith('.') && !value.includes('..'))
const id = identifier(1, 64)
const title = z.string().min(1).max(80).refine((value) => value.trim().length > 0)
const order = z.number().int().min(-1000).max(1000).optional()
const condition = z.enum(['always', 'projectOpen']).optional()
const uniqueStrings = z.array(z.string().min(1).max(128)).max(64).refine((items) => new Set(items).size === items.length)
const path = z.string().superRefine((value, ctx) => {
  try { validatePluginPath(value) } catch { ctx.addIssue({ code: 'custom', message: 'Invalid relative path' }) }
})
export const pluginViewSchema = z.object({
  id, title, entry: path.refine((value) => value.endsWith('.html')),
  location: z.enum(['workspace', 'right', 'workbench', 'settings', 'island', 'window']), scope: z.enum(['application', 'project']),
  instancePolicy: z.enum(['single', 'multiple']), icon: z.enum(['puzzle', 'book', 'list', 'chart', 'file', 'code', 'clock']).optional(), order,
  frame: z.literal('plugin').optional(),
}).strict()
export const pluginCommandSchema = z.object({ id, title, action: z.object({ type: z.literal('openView'), view: id }).strict() }).strict()
export const pluginIslandSchema = z.object({
  id, title, scope: z.enum(['application', 'project']), order,
  actions: z.array(id).max(3).refine(items => new Set(items).size === items.length).optional(),
}).strict()
export const pluginMenuSchema = z.object({ location: z.enum(['toolbox', 'workspace-add']), command: id, when: condition, order }).strict()
export const pluginKeybindingSchema = z.object({
  command: id, key: z.string().refine((value) => normalizePluginKeybinding(value) !== null && !isReservedPluginKeybinding(value)),
  mac: z.string().refine((value) => normalizePluginKeybinding(value) !== null && !isReservedPluginKeybinding(value)).optional(), when: condition,
}).strict()
const permission = z.union([
  z.object({ name: z.literal('workspace.directories.list'), paths: z.array(z.union([z.literal('.'), path]))
    .min(1).max(16).refine(items => new Set(items.map(item => item.toLowerCase())).size === items.length)
    .refine(items => !items.some(isSensitivePluginPath)) }).strict(),
  z.object({ name: z.literal('network.fetch'), origins: z.array(networkOriginSchema).min(1).max(16).refine(items => new Set(items).size === items.length) }).strict(),
  z.object({ name: z.literal('workspace.files.read'), paths: z.array(path).min(1).max(64)
    .refine((items) => new Set(items.map((item) => item.toLowerCase())).size === items.length)
    .refine((items) => !items.some(isSensitivePluginPath)) }).strict(),
  z.object({ name: z.enum(['tools.automations', 'tools.repository', 'workspace.context.read', 'roundtable.run', 'roundtable.attachments.read', 'plugin.storage', 'ui.views.open', 'ui.workspace', 'ui.toast', 'ui.island', 'documents.read', 'documents.edit', 'documents.draft', 'configuration.read', 'configuration.propose', 'tasks.run', 'credentials.use', 'events.public', 'services.public', 'agent.services', 'models.generate', 'agent.skills', 'agent.context', 'ui.windows', 'ui.themes', 'memory.personal', 'runtime.native']) }).strict(),
])
export const pluginManifestSchema = z.object({
  schemaVersion: z.literal(1), id: identifier(3, 128).refine((value) => !value.startsWith('janusx.')),
  name: title, description: z.string().max(1000).optional(), version: z.string().refine((value) => semver.valid(value) !== null),
  engines: z.object({ pluginApi: z.string().max(128).refine((value) => Boolean(value.trim()) && semver.validRange(value) !== null) }).strict(),
  capabilities: z.object({ required: uniqueStrings, optional: uniqueStrings }).strict(),
  native: z.object({ entry: path.refine(value => value.endsWith('.cjs')), dataVersion: z.number().int().positive(),
    lifecycle: z.enum(['background', 'session', 'view']).optional(),
    methods: z.array(id).min(1).max(128).refine(items => new Set(items).size === items.length),
    mcp: z.object({ entry: path.refine(value => value.endsWith('.cjs')), command: id }).strict().optional() }).strict().optional(),
  permissions: z.array(permission).max(PLUGIN_PERMISSION_NAMES.length).refine((items) => new Set(items.map((item) => item.name)).size === items.length),
  contributes: z.object({ views: z.array(pluginViewSchema).max(16), commands: z.array(pluginCommandSchema).max(64).optional(),
    roundtable: z.object({ entry: path.refine(value => value.startsWith('dist/') && value.endsWith('.json')) }).strict().optional(),
    themes: z.array(pluginThemeSchema).min(1).max(4).optional(),
    skills: z.array(pluginSkillSchema).min(1).max(8).optional(),
    contextProviders: z.array(pluginContextProviderSchema).min(1).max(8).optional(),
    workflows: z.array(pluginWorkflowSchema).min(1).max(8).optional(),
    tasks: z.array(pluginTaskSchema).min(1).max(16).optional(), credentials: z.array(pluginCredentialSchema).min(1).max(16).optional(),
    events: z.array(pluginPublicEventSchema).min(1).max(16).optional(), services: z.array(pluginPublicServiceSchema).min(1).max(16).optional(),
    consumes: z.object({ events: z.array(pluginConsumptionSchema).max(16).optional(), services: z.array(pluginConsumptionSchema).max(16).optional() }).strict().optional(),
    menus: z.array(pluginMenuSchema).max(128).optional(), keybindings: z.array(pluginKeybindingSchema).max(32).optional(),
    island: z.array(pluginIslandSchema).max(4).optional(), viewers: z.array(pluginViewerSchema).max(16).optional(),
    settings: z.array(pluginSettingSchema).min(1).max(64).optional(),
    settingMigrations: z.array(pluginSettingMigrationSchema).min(1).max(64).optional(),
    configurationViews: z.object({ application: id.optional(), project: id.optional() }).strict()
      .refine(value => Boolean(value.application || value.project)).optional() }).strict(),
}).strict().superRefine((manifest, ctx) => {
  const { views, commands = [], menus = [], keybindings = [] } = manifest.contributes
  const fail = (message: string) => ctx.addIssue({ code: 'custom', message })
  const { tasks = [], credentials = [], events = [], services = [], consumes } = manifest.contributes
  if (manifest.contributes.roundtable && (manifest.id !== 'official.roundtable' || !manifest.capabilities.required.includes('agent.roundtable.v1')
    || !manifest.permissions.some(item => item.name === 'roundtable.run'))) fail('Roundtable requires the Island roundtable provider and model generation grant')
  if (!manifest.contributes.roundtable && (manifest.capabilities.required.includes('agent.roundtable.v1') || manifest.permissions.some(item => item.name === 'roundtable.run' || item.name === 'roundtable.attachments.read'))) fail('Roundtable capabilities require a workflow entry')
  for (const tool of ['automations', 'repository'] as const) {
    const capability = manifest.capabilities.required.includes('workbench.' + tool + '.v1')
    const permission = manifest.permissions.some(item => item.name === 'tools.' + tool)
    if ((capability || permission) && (!capability || !permission || manifest.id !== 'official.' + tool)) fail('Invalid workbench tool identity or grant')
  }
  const skills = manifest.contributes.skills ?? []
  const providers = manifest.contributes.contextProviders ?? []
  const themes = manifest.contributes.themes ?? []
  if (!views.length && !tasks.length && !skills.length && !providers.length && !themes.length && !manifest.native && !manifest.contributes.roundtable) fail('A plugin requires a view, task, skill, context provider, theme, roundtable workflow or native service')
  const needs = (used: boolean, capability: string, permission: string) => {
    if (used && (!manifest.capabilities.required.includes(capability) || !manifest.permissions.some(item => item.name === permission))) fail(`Requires ${capability} and ${permission}`)
  }
  needs(manifest.capabilities.required.includes('agent.personal-memory.v1') || manifest.permissions.some(item => item.name === 'memory.personal'), 'agent.personal-memory.v1', 'memory.personal')
  needs(Boolean(manifest.native), 'runtime.native', 'runtime.native')
  needs(manifest.capabilities.required.includes('desktop.native'), 'runtime.native', 'runtime.native')
  if (manifest.capabilities.required.includes('desktop.containers') && !manifest.capabilities.required.includes('desktop.native')) fail('Container desktop services require desktop.native')
  needs(views.some(view => view.frame === 'plugin'), 'views.workbench.frame', 'ui.views.open')
  if (manifest.capabilities.required.includes('views.workbench.worktrees') && !views.some(view => view.frame === 'plugin' && view.scope === 'project')) fail('Worktree switching requires a project workbench frame')
  if (manifest.capabilities.required.includes('views.workbench.rebind') && !views.some(view => view.frame === 'plugin' && view.scope === 'project')) fail('Context rebinding requires a project workbench frame')
  if (views.some(view => view.frame && view.location !== 'workbench')) fail('Plugin frames require workbench views')
  needs(manifest.permissions.some(item => item.name === 'ui.workspace'), 'workspace.handoff', 'ui.workspace')
  needs(manifest.capabilities.required.includes('models.agent.progress'), 'models.agent.progress', 'models.generate')
  if ([manifest.native?.entry, manifest.native?.mcp?.entry].some(entry => entry && !entry.startsWith('dist/'))) fail('Native entries must be in dist')
  if (manifest.permissions.some(item => item.name === 'runtime.native') && !manifest.native) fail('Native permission requires a native service')
  needs(views.some(view => view.location === 'window'), 'views.window', 'ui.windows')
  needs(views.some(view => view.location === 'settings'), 'views.settings', 'ui.views.open')
  if (views.some(view => view.location === 'settings' && (view.scope !== 'application' || view.instancePolicy !== 'single'))) fail('Settings pages require application scope and a single instance')
  if (views.some(view => view.instancePolicy === 'multiple') && (!manifest.capabilities.required.includes('views.multiple')
    || views.some(view => view.instancePolicy === 'multiple' && view.location !== 'workspace'))) fail('Multiple instances require views.multiple and workspace views')
  needs(themes.length > 0, 'themes.palette', 'ui.themes')
  needs(manifest.permissions.some(item => item.name === 'workspace.directories.list'), 'files.listDirectory', 'workspace.directories.list')
  if (new Set(themes.map(item => item.id)).size !== themes.length) fail('Duplicate theme')
  if (manifest.permissions.some(item => item.name === 'ui.themes') && !themes.length) fail('Theme permission requires a palette')
  if (manifest.permissions.some(item => item.name === 'ui.windows') && !views.some(view => view.location === 'window')) fail('Window permission requires a window view')
  for (const items of [tasks, credentials, events, services]) if (new Set(items.map(item => item.id)).size !== items.length) fail('Duplicate background contribution')
  for (const items of [consumes?.events ?? [], consumes?.services ?? []]) if (new Set(items.map(item => `${item.plugin}/${item.id}`)).size !== items.length) fail('Duplicate consumption')
  needs(tasks.length > 0, 'tasks.declarative', 'tasks.run')
  needs(tasks.some(task => task.steps.some(step => step.type === 'service' && step.inputFromTask !== undefined)), 'tasks.inputBindings', 'tasks.run')
  needs(providers.length > 0, 'agent.context', 'agent.context')
  needs(providers.length > 0, 'files.readText', 'workspace.files.read')
  if (new Set(providers.map(item => item.id)).size !== providers.length) fail('Duplicate context provider')
  if (manifest.permissions.some(item => item.name === 'agent.context') && !providers.length) fail('Context permission requires a provider')
  for (const provider of providers) if (!manifest.permissions.some(item => item.name === 'workspace.files.read' && item.paths.includes(provider.path))) fail('Context file must be explicitly granted')
  const workflows = manifest.contributes.workflows ?? []
  needs(workflows.length > 0, 'agent.workflows', 'agent.services')
  const workflowTasks = new Set<string>()
  if (new Set(workflows.map(item => item.id)).size !== workflows.length) fail('Duplicate workflow contribution')
  for (const workflow of workflows) {
    const service = services.find(item => item.id === workflow.service && item.version === workflow.version && item.consumers.includes('janusx.agent'))
    const task = tasks.find(item => item.id === service?.task)
    if (!task || task.steps.length > 8 || task.steps.some(step => step.type !== 'service')) fail('Workflow requires an Agent service with at most eight service steps')
    if (task) { if (workflowTasks.has(task.id)) fail('Workflow task must be unique'); workflowTasks.add(task.id) }
  }
  needs(skills.length > 0, 'agent.skills', 'agent.skills')
  if (new Set(skills.map(item => item.id)).size !== skills.length) fail('Duplicate skill contribution')
  if (manifest.permissions.some(item => item.name === 'agent.skills') && !skills.length) fail('Skill permission requires a skill')
  for (const skill of skills) for (const reference of skill.services) {
    const service = services.find(item => item.id === reference.service && item.version === reference.version && item.consumers.includes('janusx.agent'))
    if (!service || !tasks.some(task => task.id === service.task && task.scope === skill.scope)) fail('Skill requires an Agent service of the same scope')
  }
  needs(tasks.some(task => task.steps.some(step => step.type === 'model')), 'models.generate', 'models.generate')
  needs(credentials.length > 0, 'credentials.use', 'credentials.use')
  needs(events.length > 0 || Boolean(consumes?.events?.length), 'events.public', 'events.public')
  needs(services.length > 0 || Boolean(consumes?.services?.length), 'services.public', 'services.public')
  needs(services.some(item => item.consumers.includes('janusx.agent')), 'agent.services', 'agent.services')
  if (manifest.permissions.some(item => item.name === 'agent.services') && !services.some(item => item.consumers.includes('janusx.agent'))) fail('Agent permission requires a service for janusx.agent')
  const network = manifest.permissions.find(item => item.name === 'network.fetch')
  if (tasks.some(task => task.steps.filter(step => step.type === 'model').length > 1)) fail('Only one model step is supported per task')
  needs(Boolean(network), 'network.fetch', 'network.fetch')
  for (const credential of credentials) if (!network?.origins.includes(credential.origin)) fail('Credential origin must be network-authorized')
  for (const task of tasks) for (const step of task.steps) {
    if (step.type === 'model' && task.input[step.promptInput] !== 'string') fail('Model promptInput must reference a string task input')
    if (step.type === 'request') {
      try { const url = new URL(step.request.url)
        if (!network?.origins.includes(url.origin) || url.username || url.password || url.hash) fail('Task network target is not granted')
        if (step.request.credential && !credentials.some(item => item.id === step.request.credential && item.origin === url.origin)) fail('Unknown credential binding')
      } catch { fail('Invalid task URL') }
    }
    if (step.type === 'emit' && !events.some(item => item.id === step.event && item.scope === task.scope)) fail('Unknown task event')
    if (step.type === 'service') {
      const consumer = consumes?.services?.find(item => item.plugin === step.plugin && item.id === step.service && item.version === step.version)
      if (!consumer) fail('Undeclared task service')
      if (consumer && (step.inputFromTask !== undefined || workflowTasks.has(task.id))) {
        const sample = { ...step.input }
        for (const [target, source] of Object.entries(step.inputFromTask ?? {})) {
          if (Object.hasOwn(step.input, target) || !Object.hasOwn(task.input, source) || task.input[source] !== consumer.schema[target]) fail('Invalid task input binding')
          sample[target] = task.input[source] === 'string' ? '' : task.input[source] === 'number' ? 0 : false
        }
        if (!matchesPluginMessage(consumer.schema, sample)) fail('Service step input does not match declared schema')
      }
    }
  }
  for (const service of services) if (!tasks.some(task => task.id === service.task)) fail('Unknown service task')
  const settings = manifest.contributes.settings ?? []
  const configurationViews = manifest.contributes.configurationViews
  if (configurationViews) {
    if (!settings.length || !manifest.capabilities.required.includes('configuration.customViews')
      || !manifest.permissions.some(item => item.name === 'configuration.propose')) fail('Custom configuration views require settings, configuration.customViews and configuration.propose')
    for (const scope of ['application', 'project'] as const) if (configurationViews[scope]
      && !views.some(view => view.id === configurationViews[scope] && view.location === 'workbench' && view.scope === scope)) fail('Custom configuration view requires a workbench view of the same scope')
  }
  if (manifest.permissions.some(item => item.name === 'configuration.propose') && !configurationViews) fail('Configuration proposals require a declared editor view')
  const migrations = manifest.contributes.settingMigrations ?? []
  if (migrations.length && (!settings.length || !manifest.capabilities.required.includes('configuration.migrations'))) fail('Setting migrations require settings and configuration.migrations')
  if (new Set(migrations.map(item => item.from)).size !== migrations.length || new Set(migrations.map(item => item.to)).size !== migrations.length) fail('Ambiguous setting migrations')
  for (const migration of migrations) {
    if (settings.some(setting => setting.key === migration.from) || !settings.some(setting => setting.key === migration.to)) fail('Migration must rename a retired key to a current setting')
  }
  if (manifest.capabilities.required.includes('configuration.open') && !settings.length && !credentials.length) fail('Configuration navigation requires settings or credentials')
  if (new Set(settings.map(setting => setting.key)).size !== settings.length) fail('Duplicate setting key')
  if (settings.length && (!manifest.capabilities.required.includes('configuration.settings')
    || !manifest.permissions.some(permission => permission.name === 'configuration.read'))) fail('Settings require configuration.settings and configuration.read')
  for (const setting of settings) {
    if (!isPluginSettingValue(setting, setting.default)) fail('Invalid setting default')
    if (setting.type === 'string' && (setting.minLength ?? 0) > (setting.maxLength ?? 4096)) fail('Invalid string bounds')
    if (setting.type === 'number' && (setting.minimum ?? -Infinity) > (setting.maximum ?? Infinity)) fail('Invalid number bounds')
  }
  if (new Set(views.map((view) => view.id)).size !== views.length || new Set(commands.map((command) => command.id)).size !== commands.length) fail('Duplicate contribution ID')
  if (commands.some((command) => !views.some((view) => view.id === command.action.view))) fail('Command references an unknown view')
  if ([...menus, ...keybindings].some((entry) => !commands.some((command) => command.id === entry.command))) fail('Entry references an unknown command')
  if (new Set(menus.map((menu) => `${menu.location}:${menu.command}`)).size !== menus.length) fail('Duplicate menu entry')
  if (manifest.capabilities.required.some((item) => manifest.capabilities.optional.includes(item))) fail('Required and optional capabilities overlap')
  const viewers = manifest.contributes.viewers ?? []
  if (new Set(viewers.map(viewer => viewer.id)).size !== viewers.length) fail('Duplicate viewer ID')
  if (viewers.length && (!manifest.permissions.some(item => item.name === 'documents.read')
    || !manifest.capabilities.required.includes('documents.viewers') || !manifest.capabilities.required.includes('documents.readText'))) fail('Viewers require documents.read and required document capabilities')
  for (const viewer of viewers) if (!views.some(view => view.id === viewer.view && view.scope === 'project' && view.location === 'workspace')) fail('Viewer requires a project workspace view')
  if (manifest.permissions.some(item => item.name === 'documents.edit') && (!viewers.length
    || !manifest.capabilities.required.includes('documents.applyEdit'))) fail('Document editing requires viewers and the required documents.applyEdit capability')
  if (manifest.permissions.some(item => item.name === 'documents.draft') && (!manifest.permissions.some(item => item.name === 'documents.edit')
    || !manifest.capabilities.required.includes('documents.draft'))) fail('Draft sessions require document editing and documents.draft')
  const island = manifest.contributes.island ?? []
  if (new Set(island.map(item => item.id)).size !== island.length) fail('Duplicate Island ID')
  if (island.length && !manifest.permissions.some(item => item.name === 'ui.island')) fail('Island requires ui.island permission')
  for (const item of island) for (const action of item.actions ?? []) {
    const command = commands.find(command => command.id === action)
    const view = views.find(view => view.id === command?.action.view)
    if (!view || view.scope !== item.scope || !manifest.permissions.some(item => item.name === 'ui.views.open')) fail('Island action requires a declared command of the same scope and ui.views.open')
  }
})

export type PluginManifest = z.infer<typeof pluginManifestSchema>
export type PluginView = z.infer<typeof pluginViewSchema>
export type PluginCommand = z.infer<typeof pluginCommandSchema>
export type PluginMenu = z.infer<typeof pluginMenuSchema>
export type PluginKeybinding = z.infer<typeof pluginKeybindingSchema>
export type PluginPermission = PluginManifest['permissions'][number]

export function parsePluginManifest(source: string, host: { apiVersion: string; capabilities: readonly string[] } = {
  apiVersion: PLUGIN_API_VERSION, capabilities: PLUGIN_CAPABILITIES,
}): PluginManifest {
  if (new TextEncoder().encode(source).byteLength > 64 * 1024) throw new PluginError('PACKAGE_LIMIT_EXCEEDED', 'Manifest exceeds 64 KiB.')
  const errors: ParseError[] = []
  let tree: JsonNode | undefined
  try { tree = parseTree(source, errors, { disallowComments: true, allowTrailingComma: false }) } catch {
    throw new PluginError('MANIFEST_INVALID', 'Manifest is too deeply nested.')
  }
  function inspect(node: JsonNode, depth = 0): void {
    if (depth > 64) throw new PluginError('MANIFEST_INVALID', 'Manifest is too deeply nested.')
    if (node.type === 'object') {
      const keys = node.children?.map((property) => property.children?.[0].value) ?? []
      if (new Set(keys).size !== keys.length) throw new PluginError('MANIFEST_INVALID', 'Duplicate JSON key.')
    }
    for (const child of node.children ?? []) inspect(child, depth + 1)
  }
  if (!tree || errors.length) throw new PluginError('MANIFEST_INVALID', 'Manifest must be strict JSON.')
  try { inspect(tree) } catch (error) {
    if (error instanceof PluginError) throw error
    throw new PluginError('MANIFEST_INVALID', 'Manifest is too deeply nested.')
  }
  let value: unknown
  try { value = JSON.parse(source) } catch { throw new PluginError('MANIFEST_INVALID', 'Manifest must be strict JSON.') }
  const raw = value as { permissions?: unknown; contributes?: { views?: unknown } }
  if (raw && Array.isArray(raw.permissions) && raw.permissions.some((item: unknown) => item && typeof item === 'object'
    && 'name' in item && !PLUGIN_PERMISSION_NAMES.includes(item.name as typeof PLUGIN_PERMISSION_NAMES[number]))) {
    throw new PluginError('UNSUPPORTED_PERMISSION', 'Manifest requests an unsupported permission.')
  }
  if (raw && typeof raw === 'object') {
    const paths: unknown[] = []
    if (Array.isArray(raw.contributes?.views)) for (const view of raw.contributes.views) {
      if (view && typeof view === 'object' && 'entry' in view) paths.push(view.entry)
    }
    if (Array.isArray(raw.permissions)) for (const permission of raw.permissions) {
      if (permission && typeof permission === 'object' && 'paths' in permission && Array.isArray(permission.paths)) {
        paths.push(...permission.paths.filter((item: unknown) => !(permission.name === 'workspace.directories.list' && item === '.')))
      }
    }
    for (const path of paths) if (typeof path === 'string') validatePluginPath(path)
  }
  const result = pluginManifestSchema.safeParse(value)
  if (!result.success) throw new PluginError('MANIFEST_INVALID', result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; '))
  if (!semver.satisfies(host.apiVersion, result.data.engines.pluginApi)
    || result.data.capabilities.required.some((capability) => !host.capabilities.includes(capability))) {
    throw new PluginError('INCOMPATIBLE_API', 'Required plugin API or capability is unavailable.')
  }
  return result.data
}
