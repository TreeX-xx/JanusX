// weave:agent-superagent-engines
import type { ChatAgentEvent } from '../../shared/ipc/llm'

export function batchChatText(requestId: string, send: (event: ChatAgentEvent) => void) {
  // Start each text segment immediately, then combine bursts into one IPC message per frame.
  // A tool, context change or terminal event must never overtake pending text.
  let textFrame: NodeJS.Timeout | undefined
  let frameText = ''
  let nextFrame = 0
  const flushTextFrame = () => {
    clearTimeout(textFrame)
    textFrame = undefined
    if (!frameText) return
    send({ type: 'text_delta', requestId, delta: frameText })
    frameText = ''
    nextFrame = performance.now() + 16
  }
  const sendAgentEvent = (agentEvent: ChatAgentEvent) => {
    if (agentEvent.type === 'text_delta') {
      frameText += agentEvent.delta
      const delay = nextFrame - performance.now()
      if (delay <= 0 || frameText.length >= 8192) flushTextFrame()
      else textFrame ??= setTimeout(flushTextFrame, Math.ceil(delay))
      return
    }
    flushTextFrame()
    nextFrame = 0
    send(agentEvent)
  }
  return { emit: sendAgentEvent, flush: flushTextFrame }
}
