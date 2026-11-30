import { startNativePlugin } from '@janusx/plugin-sdk/native'
import { createProfileService } from './service'

startNativePlugin(createProfileService)
