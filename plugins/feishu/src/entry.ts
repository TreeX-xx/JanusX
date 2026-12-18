// weave:remote-feishu
import { startNativePlugin } from '@janusx/plugin-sdk/native'
import { createFeishuService } from './service'
startNativePlugin(createFeishuService)
