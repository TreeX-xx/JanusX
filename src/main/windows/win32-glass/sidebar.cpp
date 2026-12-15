// Note: .agents/notes/workbench/appearance/standalone-editor-initial-theme.md
#include <windows.h>
#include <commctrl.h>
#include <dispatcherqueue.h>
#include <dwmapi.h>
#include <windows.ui.composition.interop.h>
#include <winrt/Windows.System.h>
#include <winrt/Windows.UI.Composition.Desktop.h>
#include <node_api.h>
#include <algorithm>
#include <cmath>
#include <memory>

namespace {
using namespace winrt::Windows::UI::Composition;
using winrt::Windows::System::DispatcherQueue;
using winrt::Windows::System::DispatcherQueueController;

struct SidebarGlass {
    DispatcherQueueController queue{nullptr};
    Compositor compositor{nullptr};
    Desktop::DesktopWindowTarget target{nullptr};
    SpriteVisual surface{nullptr};
    double widthDips = 0;

    explicit SidebarGlass(HWND window) {
        const BOOL enabled = TRUE;
        // DWMWA_USE_HOSTBACKDROPBRUSH is available from build 22000. The Windows 10 SDK omits its name.
        constexpr DWORD hostBackdropAttribute = 17;
        winrt::check_hresult(DwmSetWindowAttribute(window, hostBackdropAttribute, &enabled, sizeof(enabled)));
        if (!DispatcherQueue::GetForCurrentThread()) {
            DispatcherQueueOptions options{sizeof(DispatcherQueueOptions), DQTYPE_THREAD_CURRENT, DQTAT_COM_NONE};
            winrt::check_hresult(CreateDispatcherQueueController(options,
                reinterpret_cast<ABI::Windows::System::IDispatcherQueueController**>(winrt::put_abi(queue))));
        }
        compositor = Compositor();
        auto desktop = compositor.as<ABI::Windows::UI::Composition::Desktop::ICompositorDesktopInterop>();
        winrt::check_hresult(desktop->CreateDesktopWindowTarget(window, FALSE,
            reinterpret_cast<ABI::Windows::UI::Composition::Desktop::IDesktopWindowTarget**>(winrt::put_abi(target))));
        surface = compositor.CreateSpriteVisual();
        surface.Brush(compositor.CreateHostBackdropBrush());
        surface.RelativeSizeAdjustment({0, 1});
        surface.IsVisible(false);
        target.Root(surface);
    }

    void resize(HWND window, UINT dpi) {
        RECT client{};
        GetClientRect(window, &client);
        const double pixels = std::min(widthDips * dpi / 96.0, static_cast<double>(client.right));
        surface.Size({static_cast<float>(std::round(pixels)), 0});
    }

    void update(HWND window, double percent, double width) {
        const float reveal = static_cast<float>(percent / 100);
        const bool visible = width > 0 && percent > 0 && percent < 100;
        widthDips = visible ? width : 0;
        if (visible) {
            resize(window, GetDpiForWindow(window));
            surface.Opacity(std::min(1.0f, 4 * reveal) * (1 - reveal));
        }
        surface.IsVisible(visible);
    }
};

void hideWindowBorder(HWND window) {
    // DWMWA_BORDER_COLOR and DWMWA_COLOR_NONE are absent from the Windows 10 SDK.
    constexpr DWORD borderColorAttribute = 34;
    constexpr COLORREF noBorder = 0xFFFFFFFE;
    DwmSetWindowAttribute(window, borderColorAttribute, &noBorder, sizeof(noBorder));
}

LRESULT CALLBACK glassLifetime(HWND window, UINT message, WPARAM wparam, LPARAM lparam, UINT_PTR id, DWORD_PTR data) {
    auto* glass = reinterpret_cast<SidebarGlass*>(data);
    if (message == WM_NCDESTROY) {
        RemoveWindowSubclass(window, glassLifetime, id);
        delete glass;
    } else if (message == WM_DPICHANGED && glass && glass->widthDips > 0) {
        // Moving between monitors can keep the same CSS width and skip the renderer observer.
        try { glass->resize(window, LOWORD(wparam)); }
        catch (const winrt::hresult_error&) { /* The next layout update reapplies the width. */ }
    }
    const LRESULT result = DefSubclassProc(window, message, wparam, lparam);
    // Electron reapplies the system border color on activation and accent changes.
    if (message == WM_ACTIVATE || message == WM_DWMCOLORIZATIONCOLORCHANGED || message == WM_SETTINGCHANGE) {
        hideWindowBorder(window);
    }
    return result;
}

napi_value setTransparency(napi_env env, napi_callback_info info) {
    size_t count = 3, length = 0;
    napi_value args[3], result;
    void* handle = nullptr;
    double percent, width;
    if (napi_get_cb_info(env, info, &count, args, nullptr, nullptr) != napi_ok || count != 3 ||
        napi_get_buffer_info(env, args[0], &handle, &length) != napi_ok || length != sizeof(HWND) ||
        napi_get_value_double(env, args[1], &percent) != napi_ok || !std::isfinite(percent) || percent < 0 || percent > 100 ||
        napi_get_value_double(env, args[2], &width) != napi_ok || !std::isfinite(width) || width < 0) {
        napi_throw_type_error(env, nullptr, "Expected a window handle, a percentage and a sidebar width");
        return nullptr;
    }
    const HWND window = *static_cast<HWND*>(handle);
    bool applied = false;
    try {
        if (GetWindowThreadProcessId(window, nullptr) == GetCurrentThreadId()) {
            DWORD_PTR data = 0;
            if (!GetWindowSubclass(window, glassLifetime, 1, &data)) {
                // Keep the native resize frame borderless even if the sidebar backdrop cannot initialize.
                winrt::check_bool(SetWindowSubclass(window, glassLifetime, 1, 0));
                hideWindowBorder(window);
            }
            if (!data) {
                auto glass = std::make_unique<SidebarGlass>(window);
                data = reinterpret_cast<DWORD_PTR>(glass.get());
                winrt::check_bool(SetWindowSubclass(window, glassLifetime, 1, data));
                glass.release(); // WM_NCDESTROY owns the composition target from here.
            }
            reinterpret_cast<SidebarGlass*>(data)->update(window, percent, width);
            applied = true;
        }
    } catch (const winrt::hresult_error& error) {
        napi_throw_error(env, nullptr, winrt::to_string(error.message()).c_str());
        return nullptr;
    } catch (const std::exception& error) {
        napi_throw_error(env, nullptr, error.what());
        return nullptr;
    }
    napi_get_boolean(env, applied, &result);
    return result;
}
} // namespace

NAPI_MODULE_INIT() {
    napi_value function;
    napi_create_function(env, "setTransparency", NAPI_AUTO_LENGTH, setTransparency, nullptr, &function);
    napi_set_named_property(env, exports, "setTransparency", function);
    return exports;
}
