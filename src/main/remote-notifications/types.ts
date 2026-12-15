export type { RemoteNotificationEvent, RemoteNotificationType, RemoteNotificationSeverity, RemoteNotificationProvider, RemoteProviderId, RemoteSendResult, RemoteProviderSendOptions } from '../../shared/notifications'
import type { RemoteNotificationSettings } from '../../shared/notifications'

export interface RemoteNotificationDispatchOptions {
  settings?: RemoteNotificationSettings
}
