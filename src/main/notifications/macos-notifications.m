// Read the running app's own notification grants without requesting authorization.
// A separate helper would see its own bundle identity. weave:workbench-island-notifications
#import <UserNotifications/UserNotifications.h>
#include <node_api.h>

static const char *permission(UNNotificationSettings *settings) {
    if (!settings) return "unknown";
    switch (settings.authorizationStatus) {
        case UNAuthorizationStatusDenied: return "denied";
        case UNAuthorizationStatusNotDetermined: return "undetermined";
        case UNAuthorizationStatusProvisional: return "quiet";
        case UNAuthorizationStatusAuthorized:
            if (settings.alertSetting == UNNotificationSettingDisabled || settings.alertStyle == UNAlertStyleNone) return "quiet";
            return settings.alertSetting == UNNotificationSettingEnabled ? "allowed" : "unknown";
        default: return "unknown";
    }
}

// UserNotifications may complete on a background queue. Only touch JS on Node's thread.
static void deliver(napi_env env, napi_value callback, void *context, void *data) {
    if (!env || !callback) return;
    napi_value result, receiver;
    napi_get_undefined(env, &receiver);
    napi_create_string_utf8(env, data, NAPI_AUTO_LENGTH, &result);
    napi_call_function(env, receiver, callback, 1, &result, NULL);
}

static napi_value readPermission(napi_env env, napi_callback_info info) {
    size_t count = 1;
    napi_value callback, name, result;
    napi_threadsafe_function reply;
    napi_create_string_utf8(env, "JanusXNotificationSettings", NAPI_AUTO_LENGTH, &name);
    if (napi_get_cb_info(env, info, &count, &callback, NULL, NULL) != napi_ok || count != 1 ||
        napi_create_threadsafe_function(env, callback, NULL, name, 1, 1, NULL, NULL, NULL, deliver, &reply) != napi_ok) {
        napi_throw_type_error(env, NULL, "Expected a notification settings callback");
        return NULL;
    }
    napi_unref_threadsafe_function(env, reply);
    @try {
        [UNUserNotificationCenter.currentNotificationCenter getNotificationSettingsWithCompletionHandler:^(UNNotificationSettings *settings) {
            // Only static string literals cross the queue.
            napi_status status = napi_call_threadsafe_function(reply, (void *)permission(settings), napi_tsfn_nonblocking);
            if (status != napi_closing) napi_release_threadsafe_function(reply, napi_tsfn_release);
        }];
    } @catch (NSException *exception) {
        napi_release_threadsafe_function(reply, napi_tsfn_abort);
        napi_throw_error(env, NULL, "Unable to read macOS notification settings");
        return NULL;
    }
    napi_get_undefined(env, &result);
    return result;
}

NAPI_MODULE_INIT() {
    napi_value function;
    napi_create_function(env, "readPermission", NAPI_AUTO_LENGTH, readPermission, NULL, &function);
    napi_set_named_property(env, exports, "readPermission", function);
    return exports;
}
