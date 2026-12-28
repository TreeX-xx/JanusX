import type { ChatContextStatus as HostContextStatus } from '@janus-agent/chat-core'
export type { ChatContextCheckpoint } from '@janus-agent/chat-core'

/** A native thread can compact independently of the durable Janus checkpoint. */
export type ChatContextStatus = HostContextStatus & { nativeCompacted?: boolean }
