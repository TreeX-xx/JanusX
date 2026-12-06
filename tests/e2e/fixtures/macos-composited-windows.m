#import <AppKit/AppKit.h>
#import <QuartzCore/CALayer.h>
#import <ScreenCaptureKit/ScreenCaptureKit.h>
#include <limits.h>
#include <node_api.h>

// Capture only the two fixture windows owned by this Electron process.
static napi_value capture(napi_env env, napi_callback_info info) {
    size_t count = 3;
    napi_value args[3], result;
    uint32_t frontID, backID;
    char buffer[PATH_MAX];
    napi_get_cb_info(env, info, &count, args, NULL, NULL);
    napi_get_value_uint32(env, args[0], &frontID);
    napi_get_value_uint32(env, args[1], &backID);
    napi_get_value_string_utf8(env, args[2], buffer, sizeof(buffer), NULL);
    NSString *path = [NSString stringWithUTF8String:buffer];
    void (^fail)(NSString *) = ^(NSString *reason) {
        [reason writeToFile:[path stringByAppendingString:@".error"] atomically:YES encoding:NSUTF8StringEncoding error:nil];
    };
    [SCShareableContent getCurrentProcessShareableContentWithCompletionHandler:^(SCShareableContent *content, NSError *error) {
        SCWindow *front = nil, *back = nil;
        for (SCWindow *window in content.windows) {
            if (window.windowID == frontID) front = window;
            if (window.windowID == backID) back = window;
        }
        if (!front || !back) { fail(error.localizedDescription ?: @"Fixture windows not available"); return; }
        for (SCDisplay *display in content.displays) {
            if (!CGRectContainsPoint(display.frame, CGPointMake(CGRectGetMidX(front.frame), CGRectGetMidY(front.frame)))) continue;
            SCContentFilter *filter = [[SCContentFilter alloc] initWithDisplay:display includingWindows:@[front, back]];
            SCStreamConfiguration *config = [SCStreamConfiguration new];
            // Include a margin of the same background outside the workbench for pixel comparisons.
            config.sourceRect = CGRectOffset(back.frame, -display.frame.origin.x, -display.frame.origin.y);
            config.width = (size_t)back.frame.size.width;
            config.height = (size_t)back.frame.size.height;
            config.showsCursor = NO;
            config.ignoreShadowsDisplay = NO;
            [SCScreenshotManager captureImageWithFilter:filter configuration:config completionHandler:^(CGImageRef image, NSError *failure) {
                if (!image) { fail(failure.localizedDescription ?: @"Window capture failed"); return; }
                NSBitmapImageRep *bitmap = [[NSBitmapImageRep alloc] initWithCGImage:image];
                NSData *png = [bitmap representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
                if (![png writeToFile:path atomically:YES]) fail(@"Could not write the fixture image");
            }];
            return;
        }
        fail(@"No display contains the test window");
    }];
    napi_get_undefined(env, &result);
    return result;
}

// Route the click through AppKit's window hit testing, which a CDP mouse click bypasses.
static napi_value click(napi_env env, napi_callback_info info) {
    size_t count = 3;
    napi_value args[3], result;
    uint32_t windowID;
    double x, y;
    napi_get_cb_info(env, info, &count, args, NULL, NULL);
    napi_get_value_uint32(env, args[0], &windowID);
    napi_get_value_double(env, args[1], &x);
    napi_get_value_double(env, args[2], &y);
    NSWindow *window = [NSApp windowWithWindowNumber:windowID];
    NSView *root = window.contentView;
    NSPoint point = NSMakePoint(x, root.isFlipped ? y : NSHeight(root.bounds) - y);
    NSPoint location = [root convertPoint:point toView:nil];
    for (NSNumber *type in @[@(NSEventTypeMouseMoved), @(NSEventTypeLeftMouseDown), @(NSEventTypeLeftMouseUp)]) {
        NSEvent *event = [NSEvent mouseEventWithType:type.unsignedIntegerValue location:location
            modifierFlags:0 timestamp:NSProcessInfo.processInfo.systemUptime windowNumber:window.windowNumber
            context:nil eventNumber:0 clickCount:1 pressure:type.unsignedIntegerValue == NSEventTypeLeftMouseDown ? 1 : 0];
        [NSApp postEvent:event atStart:NO];
    }
    napi_get_undefined(env, &result);
    return result;
}

static napi_value cornerRadius(napi_env env, napi_callback_info info) {
    size_t count = 1;
    napi_value arg, result;
    uint32_t windowID = 0;
    napi_get_cb_info(env, info, &count, &arg, NULL, NULL);
    napi_get_value_uint32(env, arg, &windowID);
    CALayer *layer = [NSApp windowWithWindowNumber:windowID].contentView.layer;
    if (!layer) {
        napi_throw_error(env, NULL, "Fixture window content layer unavailable");
        return NULL;
    }
    napi_create_double(env, layer.cornerRadius, &result);
    return result;
}

NAPI_MODULE_INIT() {
    napi_value fn;
    napi_create_function(env, "capture", NAPI_AUTO_LENGTH, capture, NULL, &fn);
    napi_set_named_property(env, exports, "capture", fn);
    napi_create_function(env, "click", NAPI_AUTO_LENGTH, click, NULL, &fn);
    napi_set_named_property(env, exports, "click", fn);
    napi_create_function(env, "cornerRadius", NAPI_AUTO_LENGTH, cornerRadius, NULL, &fn);
    napi_set_named_property(env, exports, "cornerRadius", fn);
    return exports;
}
