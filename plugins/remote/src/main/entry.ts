import { startNativePlugin } from '@janusx/plugin-sdk/native'
import { createService } from './service'
import { sshDial } from './ssh'

startNativePlugin(async (context, host) => {
  if (!context || typeof context !== 'object' || Array.isArray(context) || typeof context.directory !== 'string'
    || context.pluginId !== 'official.remote') throw Error('Invalid Remote activation')
  return createService(sshDial(context.directory), (name, value) => host.emit(name, value))
})
