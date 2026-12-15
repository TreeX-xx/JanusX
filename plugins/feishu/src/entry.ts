// Note: .agents/notes/remote/requirements/feishu-session-control.md
import { startNativePlugin } from '@janusx/plugin-sdk/native'
import { createFeishuService } from './service'
startNativePlugin(createFeishuService)
