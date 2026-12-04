#import <AppKit/AppKit.h>
#import <QuartzCore/CALayer.h>
#include <math.h>
#include <node_api.h>

// Note: .agents/notes/workbench/standalone-editor-initial-theme.md
@interface JanusWorkbenchBackdrop : NSView
@property(nonatomic, strong) NSView *material;
@property(nonatomic) CGFloat maximumOpacity;
@end

@implementation JanusWorkbenchBackdrop
- (BOOL)isAccessibilityElement { return NO; }
- (NSView *)hitTest:(NSPoint)point { return nil; }

- (instancetype)initWithFrame:(NSRect)frame {
    self = [super initWithFrame:frame];
    if (!self) return nil;
    self.autoresizingMask = NSViewHeightSizable;
    self.wantsLayer = YES;
    self.layer.masksToBounds = YES;
#if __MAC_OS_X_VERSION_MAX_ALLOWED >= 260000
    if (@available(macOS 26.0, *)) {
        // Clip the refracting perimeter outside the sidebar's visible bounds.
        NSGlassEffectView *glass = [[NSGlassEffectView alloc] initWithFrame:NSInsetRect(self.bounds, -32, -32)];
        glass.style = NSGlassEffectViewStyleClear;
        glass.cornerRadius = 0;
        self.material = glass;
        self.maximumOpacity = 1;
    }
#endif
    if (!self.material) {
        NSVisualEffectView *glass = [[NSVisualEffectView alloc] initWithFrame:self.bounds];
        glass.blendingMode = NSVisualEffectBlendingModeBehindWindow;
        glass.material = NSVisualEffectMaterialSidebar;
        glass.state = NSVisualEffectStateActive;
        self.material = glass;
        self.maximumOpacity = 0.25;
    }
    self.material.hidden = YES;
    self.material.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    [self addSubview:self.material];
    return self;
}

- (void)layout {
    [super layout];
    // Clip the content itself, without a titled window's bezel or a second outline.
    NSWindow *window = self.window;
    BOOL fillsScreen = (window.styleMask & NSWindowStyleMaskFullScreen) || window.isZoomed;
    window.contentView.layer.cornerRadius = fillsScreen ? 0 : 12;
    window.contentView.layer.masksToBounds = YES;
}
@end

static napi_value setTransparency(napi_env env, napi_callback_info info) {
    size_t count = 3, size = 0;
    napi_value args[3], result;
    double percent, width;
    void *bytes = NULL;
    if (napi_get_cb_info(env, info, &count, args, NULL, NULL) != napi_ok || count != 3 ||
        napi_get_buffer_info(env, args[0], &bytes, &size) != napi_ok || size != sizeof(NSView *) ||
        napi_get_value_double(env, args[1], &percent) != napi_ok || !isfinite(percent) ||
        percent < 0 || percent > 100 || napi_get_value_double(env, args[2], &width) != napi_ok ||
        !isfinite(width) || width < 0 || !NSThread.isMainThread) {
        napi_throw_type_error(env, NULL, "Expected an Electron NSView handle, a percentage and a sidebar width on the main thread");
        return NULL;
    }

    NSView *view = *(__unsafe_unretained NSView **)bytes;
    NSView *root = view.window.contentView;
    if (root) {
        JanusWorkbenchBackdrop *host = nil;
        for (NSView *child in root.subviews) {
            if ([child isKindOfClass:JanusWorkbenchBackdrop.class]) {
                host = (JanusWorkbenchBackdrop *)child;
                break;
            }
        }
        NSRect frame = NSMakeRect(0, 0, MIN(width, NSWidth(root.bounds)), NSHeight(root.bounds));
        if (!host) {
            host = [[JanusWorkbenchBackdrop alloc] initWithFrame:frame];
            [root addSubview:host positioned:NSWindowBelow relativeTo:nil];
            host.needsLayout = YES;
        } else {
            host.frame = frame;
        }
        // A visible AppKit material can still blur the desktop with a near-zero alpha.
        host.material.hidden = percent == 0 || percent == 100;
        CGFloat reveal = percent / 100;
        // Ease the frost in as the theme tint starts to reveal the desktop.
        host.material.alphaValue = host.maximumOpacity * MIN(1, 4 * reveal) * (1 - reveal);
    }
    napi_get_boolean(env, root != nil, &result);
    return result;
}

NAPI_MODULE_INIT() {
    napi_value function;
    napi_create_function(env, "setTransparency", NAPI_AUTO_LENGTH, setTransparency, NULL, &function);
    napi_set_named_property(env, exports, "setTransparency", function);
    return exports;
}
