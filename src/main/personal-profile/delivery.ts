import type { UserMemoryDelivery } from '../../shared/memory-strength'

/** A receipt is eligible only when its complete section survives final message budgeting. */
export function containsMemoryDelivery(messages: unknown, receipt: UserMemoryDelivery): boolean {
  if (!receipt.section || !Array.isArray(messages)) return false
  return messages.some(message => {
    const content = message?.content
    return typeof content === 'string' ? content.includes(receipt.section) : Array.isArray(content)
      && content.some(part => part?.type === 'text' && typeof part.text === 'string' && part.text.includes(receipt.section))
  })
}

/** Wait for provider output, rather than counting a stream object that may never be consumed. */
export function trackMemoryStream<T extends object>(result: T, delivered: () => Promise<void>): T {
  let recorded = false
  const streams = new Map<PropertyKey, AsyncIterable<unknown>>()
  return new Proxy(result, { get(target, key) {
    const value: unknown = Reflect.get(target, key, target)
    if ((key !== 'textStream' && key !== 'fullStream') || !value || typeof value !== 'object'
      || !(Symbol.asyncIterator in value)) return value
    if (!streams.has(key)) streams.set(key, (async function* () {
      for await (const part of value as AsyncIterable<unknown>) {
        const event = typeof part === 'object' && part !== null ? part as Record<string, unknown> : undefined
        const delta = event?.text ?? event?.textDelta ?? event?.delta
        if (!recorded && (typeof part === 'string' && part.length > 0
          || event?.type === 'tool-call' || event?.type === 'text-delta' && typeof delta === 'string' && delta.length > 0)) {
          recorded = true
          await delivered()
        }
        yield part
      }
    })())
    return streams.get(key)
  } })
}
