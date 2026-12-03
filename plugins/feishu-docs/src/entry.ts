// Note: .agents/notes/workbench/feishu-docs.md
import { startNativePlugin } from '@janusx/plugin-sdk/native'
import { createService } from './service'

startNativePlugin(createService)
