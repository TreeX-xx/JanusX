import type { RegisteredTool } from '@janus-agent/agent-core'

export const userMemorySearchSpec = {
  name: 'user-memory.search',
  description: 'Search durable user memory (habits, preferences, recent events). Person scope only; works with no workspace attached. Every match cites its fact, observation, or episode source.',
  actionRisk: 'read',
  inputSchema: {
    type: 'object',
    properties: { query: { type: 'string' } },
    required: ['query'],
    additionalProperties: false,
  },
} satisfies Omit<RegisteredTool, 'execute'>

export const userMemorySaveSpec = {
  name: 'user-memory.save',
  description: 'Queue a durable user memory for Inbox review. Returns queued with a source observation citation; a human approves the resulting candidate in the Inbox. Secrets are redacted before storage.',
  actionRisk: 'write',
  inputSchema: {
    type: 'object',
    properties: { content: { type: 'string' }, tags: { type: 'array' } },
    required: ['content'],
    additionalProperties: false,
  },
} satisfies Omit<RegisteredTool, 'execute'>

export const userMemoryForgetSpec = {
  name: 'user-memory.forget',
  description: 'Forget matching durable user memory: records durable logical forgetting for matched facts, events and their personal derivatives. Original files remain; exact content and source replay stay blocked. Person scope only; project knowledge is never touched. Requires confirm:true.',
  actionRisk: 'delete',
  inputSchema: {
    type: 'object',
    properties: { query: { type: 'string' }, confirm: { type: 'boolean' } },
    required: ['query', 'confirm'],
    additionalProperties: false,
  },
} satisfies Omit<RegisteredTool, 'execute'>
