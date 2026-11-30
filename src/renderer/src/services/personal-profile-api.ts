import type { ProfileViewAPI } from '../../../shared/personal-profile-plugin'

let pluginApi: ProfileViewAPI | undefined
export function bindProfileView(api: ProfileViewAPI) { pluginApi = api }
export function profileViewApi(): ProfileViewAPI {
  if (!pluginApi) throw new Error('Personal profile view is not connected')
  return pluginApi
}
