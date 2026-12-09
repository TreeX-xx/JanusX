import { NativeServiceError, startNativePlugin } from '@janusx/plugin-sdk/native'

startNativePlugin(async (_context, host) => ({
  async call(method, envelope, signal) {
    if (!['clients.status', 'clients.change'].includes(method) || !envelope || typeof envelope !== 'object'
      || Array.isArray(envelope) || typeof envelope.instanceId !== 'string') throw new NativeServiceError('INVALID_REQUEST')
    return host.call('mcp.' + method, envelope.input ?? null, signal)
  },
  async stop() {},
}))
