---
{
  "schema": "harness-note/2",
  "id": "c82dd68b-28d5-406a-b023-a681ccb29236",
  "kind": "note",
  "lifecycle": "accepted",
  "created": "2026-12-03",
  "updated": "2026-12-12T05:41:54.250Z",
  "module": "note://972afef3-2fc7-49de-a3ee-7e041225d28c/1967a4a6-263d-4993-8bb0-80994e05ef9a",
  "tags": ["plugins","macos","ios"]
}
---

# Build Apple Apps 的构建与模拟器预览

`official.build-apple-apps` 在当前工作树中查找 Xcode 工作区、工程和 Swift Package，列出可用 scheme。Apple Silicon Mac 上安装完整版 Xcode 后可以「仅构建」。要运行 App 或预览手机画面，还需要安装 iOS 模拟器运行时并创建一台 iPhone。插件详情在安装前展示这项要求。[清单与 SwiftUI 开发指引](../../../../plugins/build-apple-apps/manifest.json) · [工程与设备识别](../../../../plugins/build-apple-apps/src/tools.ts)

选择方案和设备后，「构建并运行」调用 Xcode 编译，等待所选设备启动，安装实际构建出的 App，再按 bundle ID 启动。Swift Package 库可单独编译。也可直接「启动预览」查看已有设备。工作台定期读取所选模拟器的画面，暂停或隐藏页面会停止抓帧。在 Simulator 或 Device Hub 窗口中进行触摸和键盘操作。[运行服务](../../../../plugins/build-apple-apps/src/service.ts) · [预览页面](../../../../plugins/build-apple-apps/src/view.tsx)

构建产物存放在插件私有目录，各工作树和工程使用独立的 DerivedData。取消任务、关闭所属页面或停用插件会中止插件发起的运行中命令，模拟器设备由 Xcode 管理。JanusX 通过宿主核验的工作树、独立原生服务和图像响应接入系统工具。[生命周期回归](../../../../tests/unit/build-apple-apps.test.ts)

已在隔离的 JanusX 桌面端安装 0.1.0 测试签名包。工具箱能识别并编译 Swift Package，也能在没有可用 iPhone 时提示安装条件。[桌面回归脚本](../../../../scripts/plugins/check-feishu-docs-apple-desktop.mjs) · [Open Vetta 产品参考](https://github.com/openvetta/vetta-official-marketplace/blob/f0a01853a90b5f48cda3c7b843b695ba063cd7c2/abilities/plugins/build-apple-apps/README.md)

在 Apple Silicon、Xcode 27.2 和 iOS 27.2（24B8117）上，「构建并运行」已从关机状态启动 iPhone 18 Pro 模拟器，安装并打开 SwiftUI 测试应用。工作台收到了 414 × 900 像素的预览画面。暂停后工作台保留同一帧，恢复后显示新的时钟读数。单独点击「启动预览」也能重新显示正在运行的应用，「在模拟器中交互」可打开 Xcode Device Hub。[工作台实测截图](../../../../docs/assets/build-apple-apps/simulator-preview.png)
