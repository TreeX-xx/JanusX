// .agents/notes/plugins/integrations/module.md
import { startNativePlugin } from '@janusx/plugin-sdk/native'
import { createService } from './service'

startNativePlugin(createService)
