// weave:plugins-integrations-apple-build
import { startNativePlugin } from '@janusx/plugin-sdk/native'
import { createService } from './service'

startNativePlugin(context => createService(context))
