// macOS 14+. Run with "swift scripts/probe-codex-cursor.swift WINDOW_ID".
// Two snapshots of one explicitly chosen test window, in a fresh temporary directory.
import AppKit
import ScreenCaptureKit

func fail(_ message: String) -> Never {
    FileHandle.standardError.write(Data((message + "\n").utf8))
    exit(1)
}

guard CommandLine.arguments.count == 2, let id = CGWindowID(CommandLine.arguments[1]), id != 0 else {
    fail("Pass the numeric window ID of a non-sensitive test window.")
}
_ = NSApplication.shared
guard CGPreflightScreenCaptureAccess() else { fail("Screen Recording permission is required.") }

do {
    let content = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
    guard let target = content.windows.first(where: { $0.windowID == id }),
          let display = content.displays.first(where: { $0.frame.contains(target.frame) })
    else { fail("Keep the test window on one display, without minimizing it.") }

    // Observed on ChatGPT 26.1212.42035. This is not a stable API or proof of task ownership.
    let candidates = content.windows.filter {
        let box = $0.frame
        return $0.owningApplication?.bundleIdentifier == "com.openai.sky.CUAService"
            && $0.windowID != id && box.width == box.height && (16...200).contains(box.width)
            && target.frame.contains(CGPoint(x: box.midX, y: box.midY))
    }
    guard candidates.count == 1, let cursor = candidates.first else {
        fail("Expected one Computer Use cursor over the test window, found \(candidates.count).")
    }
    let frame = target.frame
    print("Cursor center in window points:", cursor.frame.midX - frame.minX, cursor.frame.midY - frame.minY)
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: false,
                                            attributes: [.posixPermissions: 0o700])
    for (name, windows) in [("target", [target]), ("combined", [target, cursor])] {
        let filter = SCContentFilter(display: display, including: windows)
        let config = SCStreamConfiguration()
        config.showsCursor = false
        config.sourceRect = frame.offsetBy(dx: -display.frame.minX, dy: -display.frame.minY)
        config.width = Int(frame.width)
        config.height = Int(frame.height)
        let image: CGImage = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: config)
        guard let data = NSBitmapImageRep(cgImage: image).representation(using: .png, properties: [:])
        else { fail("PNG encoding failed.") }
        let path = directory.appendingPathComponent(name + ".png")
        try data.write(to: path)
        print(path.path)
    }
} catch {
    fail(error.localizedDescription)
}
