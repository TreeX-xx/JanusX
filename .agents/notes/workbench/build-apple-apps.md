---
{
  "schema": "harness-note/2",
  "id": "c82dd68b-28d5-406a-b023-a681ccb29236",
  "kind": "note",
  "lifecycle": "accepted",
  "created": "2026-12-03",
  "updated": "2026-12-03T12:42:00Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/19cd1394-b2cb-4819-8fde-5f12de16574c",
  "tags": ["plugins","macos","ios"]
}
---

# Build Apple Apps

`official.build-apple-apps` 在当前工作树中查找 Xcode 工作区、工程和 Swift Package，列出可用 scheme。Apple Silicon Mac 上安装完整版 Xcode 后可以「仅构建」。要运行 App 或预览手机画面，还需要安装 iOS 模拟器运行时并创建一台 iPhone。插件详情在安装前展示这项要求。[清单与 SwiftUI 开发指引](../../../plugins/build-apple-apps/manifest.json) · [工程与设备识别](../../../plugins/build-apple-apps/src/tools.ts)

选择方案和设备后，「构建并运行」调用 Xcode 编译，等待所选设备启动，安装实际构建出的 App，再按 bundle ID 启动。Swift Package 库可单独编译。也可直接「启动预览」查看已有设备。工作台定期读取所选模拟器的画面，暂停或隐藏页面会停止抓帧。在 Simulator 或 Device Hub 窗口中进行触摸和键盘操作。[运行服务](../../../plugins/build-apple-apps/src/service.ts) · [预览页面](../../../plugins/build-apple-apps/src/view.tsx)

构建产物存放在插件私有目录，各工作树和工程使用独立的 DerivedData。取消任务、关闭所属页面或停用插件会中止插件发起的运行中命令，模拟器设备由 Xcode 管理。JanusX 通过宿主核验的工作树、独立原生服务和图像响应接入系统工具。[生命周期回归](../../../tests/unit/build-apple-apps.test.ts)

隔离的 JanusX 桌面端已从测试签名包安装插件、打开工具箱、识别并编译 Swift Package。本机 Apple Silicon 和 Xcode 27.2 也已将 SwiftUI 工程编译成模拟器用的 `.app`。已验证无可用设备时的提示。安装 App、启动、抓帧和取消均有命令级测试，装有 iOS 运行时的设备画面待实测。[桌面验收脚本](../../../scripts/plugins/check-feishu-docs-apple-desktop.mjs) · [Open Vetta 产品参考](https://github.com/openvetta/vetta-official-marketplace/blob/f0a01853a90b5f48cda3c7b843b695ba063cd7c2/abilities/plugins/build-apple-apps/README.md)
