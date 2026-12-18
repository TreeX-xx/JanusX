// weave:plugins-integrations
import { startNativePlugin } from '@janusx/plugin-sdk/native'
import { createService } from './service'

startNativePlugin(createService)
