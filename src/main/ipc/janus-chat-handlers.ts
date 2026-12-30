import { CODEX_ENGINE } from '../../shared/superagent-engine'
import { ipcMain } from 'electron'
import { JANUS_CHAT_CHANNELS, type JanusChatStorageSnapshot } from '../../shared/ipc/janus-chat'
import { superAgentAvailable } from '../janus/superagent/host'
import { janusHistory } from '../janus/chat-store'
import { topicRoutingPrompt } from '../janus/superagent/routing-prompt'
import { parseTopicRoute, TOPIC_ROUTE_SYSTEM, type TopicRouteRequest } from '../../shared/conversation-topics'
import { llmService } from '../llm/LlmService'
import { generateText } from '../llm/ai-runtime'

export function registerJanusChatHandlers(): void {
  ipcMain.handle(JANUS_CHAT_CHANNELS.routeTopic, async (event, request: TopicRouteRequest) => {
    if (!request || typeof request.text !== 'string' || request.text.length > 100_000
      || !Array.isArray(request.candidates) || request.candidates.length === 0 || request.candidates.length > 100
      || (request.context !== undefined && !Array.isArray(request.context))
      || request.candidates.some(c => !c || typeof c.id !== 'string' || typeof c.title !== 'string' || !Array.isArray(c.messages))) throw new Error('Invalid topic routing request')
    if (request.providerId === CODEX_ENGINE && (!request.modelId || !event.senderFrame || event.senderFrame !== event.sender.mainFrame
      || !(await import('../janus/superagent/host')).superAgentAvailable(event.sender.id))) throw Error('SuperAgent is unavailable')
    const fallback = request.providerId && request.modelId ? undefined : await llmService.getDefaultModel()
    const providerId = request.providerId || fallback?.provider.id
    const modelId = request.modelId || fallback?.modelId
    if (!providerId || !modelId) throw new Error('No routing model configured')
    const prompt = topicRoutingPrompt(TOPIC_ROUTE_SYSTEM, request)
    if (!prompt) return { kind: 'choice' }
    const options = { system: TOPIC_ROUTE_SYSTEM, prompt,
      abortSignal: AbortSignal.timeout(30_000), maxTokens: 2048, maxRetries: 0 }
    const result = providerId === CODEX_ENGINE ? await (await import('../janus/superagent/codex-engine')).codexText(modelId, { ...options, reasoningEffort: request.reasoningEffort })
      : await generateText({ model: await llmService.getLanguageModel('janus', providerId, modelId), ...options })
    const route = parseTopicRoute(result.text, request.candidates)
    if (!route) throw new Error(result.finishReason === 'length'
      ? '话题归属判断达到输出上限，未返回完整结果。请手动选择归属。'
      : '话题归属判断未返回有效结果，请手动选择归属。')
    return route
  })
  ipcMain.handle(JANUS_CHAT_CHANNELS.openHistory, () => janusHistory.open())
  ipcMain.handle(JANUS_CHAT_CHANNELS.commitHistory, (_, change) => janusHistory.commit(change))
  ipcMain.handle(JANUS_CHAT_CHANNELS.history, (event, query) => {
    if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame) throw Error('Invalid history request')
    return janusHistory.query(query, workspace => superAgentAvailable(event.sender.id, workspace))
  })
  ipcMain.handle(JANUS_CHAT_CHANNELS.load, async () => (await janusHistory.open(true)).snapshot)
  ipcMain.handle(JANUS_CHAT_CHANNELS.saveChanges, async (_, changes: import('../../shared/ipc/janus-chat').JanusChatChanges) => {
    const current = await janusHistory.open()
    return janusHistory.commit({revision:changes.baseId ?? current.revision, active:changes.activeConversationId,
      rows:changes.conversations.map(row=>typeof row==='string'?row:{row,keep:0,keepBase:0})}).revision
  })
  ipcMain.handle(JANUS_CHAT_CHANNELS.save, async (_, snapshot: JanusChatStorageSnapshot) => {
    await janusHistory.replace(snapshot)
    return { success: true }
  })
}
