// Note: .agents/notes/plugins/integrations/build-apple-apps.md
import { startNativePlugin } from '@janusx/plugin-sdk/native'
import { createService } from './service'

startNativePlugin(context => createService(context))
