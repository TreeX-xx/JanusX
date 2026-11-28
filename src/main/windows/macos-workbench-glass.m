#import <AppKit/AppKit.h>
#include <node_api.h>

// Note: .agents/notes/workbench/standalone-editor-initial-theme.md
// This view is purely decorative. Chromium owns all mouse and accessibility targets.
@interface JanusWorkbenchBackdrop : NSView
@end

@implementation JanusWorkbenchBackdrop
- (NSView *)hitTest:(NSPoint)point { return nil; }
- (BOOL)isAccessibilityElement { return NO; }
@end

static const NSAutoresizingMaskOptions resizeWithWindow = NSViewWidthSizable | NSViewHeightSizable;

static NSView *glassSurface(NSRect bounds) {
#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 260000
    if (@available(macOS 26.0, *)) {
        // Put the material's refracting perimeter outside the visible window.
        NSGlassEffectView *glass = [[NSGlassEffectView alloc] initWithFrame:NSInsetRect(bounds, -32, -32)];
        glass.style = NSGlassEffectViewStyleRegular;
        glass.cornerRadius = 0;
        return glass;
    }
#endif
    NSVisualEffectView *glass = [[NSVisualEffectView alloc] initWithFrame:bounds];
    glass.blendingMode = NSVisualEffectBlendingModeBehindWindow;
    glass.material = NSVisualEffectMaterialSidebar;
    glass.state = NSVisualEffectStateActive;
    // Full-strength sidebar material replaces much of the underlying chroma with gray.
    glass.alphaValue = 0.25;
    return glass;
}

static napi_value install(napi_env env, napi_callback_info info) {
    size_t count = 1, size = 0;
    napi_value handle, result;
    void *bytes = NULL;
    if (napi_get_cb_info(env, info, &count, &handle, NULL, NULL) != napi_ok || count != 1 ||
        napi_get_buffer_info(env, handle, &bytes, &size) != napi_ok || size != sizeof(NSView *) || !NSThread.isMainThread) {
        napi_throw_type_error(env, NULL, "Expected an Electron NSView handle on the main thread");
        return NULL;
    }

    NSView *view = *(__unsafe_unretained NSView **)bytes;
    NSView *root = view.window.contentView;
    if (root) {
        JanusWorkbenchBackdrop *host = [[JanusWorkbenchBackdrop alloc] initWithFrame:root.bounds];
        host.autoresizingMask = resizeWithWindow;
        NSView *glass = glassSurface(host.bounds);
        glass.autoresizingMask = resizeWithWindow;
        [host addSubview:glass];
        [root addSubview:host positioned:NSWindowBelow relativeTo:nil];
    }
    napi_get_boolean(env, root != nil, &result);
    return result;
}

NAPI_MODULE_INIT() {
    napi_value function;
    napi_create_function(env, "install", NAPI_AUTO_LENGTH, install, NULL, &function);
    napi_set_named_property(env, exports, "install", function);
    return exports;
}
