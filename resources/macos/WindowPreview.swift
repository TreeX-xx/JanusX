// weave:workbench-browser-control
// One shared process. Each line on stdin requests a frame for a single window.
// No display fallback, files, audio, input injection or accessibility permission.
import AppKit
import ScreenCaptureKit

struct Source: Encodable {
    let id: CGWindowID
    let pid: pid_t
    let app: String
    let title: String
    let display: Int?
}

func send(_ value: String) {
    FileHandle.standardOutput.write(Data((value + "\n").utf8))
}

func screenIndex(_ frame: CGRect, in screens: [CGRect]) -> Int? {
    let areas = screens.map { frame.intersection($0) }.map { $0.width * $0.height }
    guard let best = areas.max(), best > 0 else { return nil }
    return areas.firstIndex(of: best)
}

// ScreenCaptureKit lists windows in desktop points, while sourceRect uses display-local points.
func crop(_ frame: CGRect, on display: CGRect) -> CGRect? {
    guard display.contains(frame) else { return nil }
    return frame.offsetBy(dx: -display.minX, dy: -display.minY)
}

let cursorService = "com.openai.sky.CUAService"

func owner(of window: SCWindow) -> SCRunningApplication? {
    guard let owner = window.owningApplication, owner.processID != getppid(),
          owner.bundleIdentifier != cursorService, !owner.applicationName.isEmpty,
          window.windowLayer == 0, window.frame.width >= 100, window.frame.height >= 60
    else { return nil }
    return owner
}

func source(_ window: SCWindow, in screens: [CGRect]) -> Source? {
    guard let owner = owner(of: window) else { return nil }
    return Source(id: window.windowID, pid: owner.processID, app: owner.applicationName,
                  title: String((window.title ?? "").prefix(200)),
                  display: screenIndex(window.frame, in: screens).map { $0 + 1 })
}

// Observed in ChatGPT 26.1212.42035. A cursor may linger after a task ends.
// Its location does not establish ownership. Never choose a target from it.
func cursor(over frame: CGRect, in windows: [SCWindow]) -> SCWindow? {
    let matches = windows.filter {
        let box = $0.frame
        return $0.owningApplication?.bundleIdentifier == cursorService
            && box.width == box.height && (16...200).contains(box.width)
            && frame.contains(CGPoint(x: box.midX, y: box.midY))
    }
    return matches.count == 1 ? matches.first : nil
}

func snapshot(_ target: SCWindow, content: SCShareableContent) async throws -> String {
    let frame = target.frame
    let config = SCStreamConfiguration()
    config.showsCursor = false
    config.ignoreShadowsSingleWindow = true
    let scale = min(1, 1024 / max(frame.width, frame.height))
    config.width = max(1, Int(frame.width * scale))
    config.height = max(1, Int(frame.height * scale))
    let filter: SCContentFilter
    if let index = screenIndex(frame, in: content.displays.map({ $0.frame })),
       let rect = crop(frame, on: content.displays[index].frame),
       let arrow = cursor(over: frame, in: content.windows) {
        filter = SCContentFilter(display: content.displays[index], including: [target, arrow])
        config.sourceRect = rect
    } else {
        // The window can straddle screens, including ones with different backing scales.
        filter = SCContentFilter(desktopIndependentWindow: target)
    }
    let image: CGImage = try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: config)
    guard let data = NSBitmapImageRep(cgImage: image).representation(using: .jpeg, properties: [.compressionFactor: 0.8])
    else { throw CocoaError(.fileReadUnknown) }
    return data.base64EncodedString()
}

@main struct WindowPreview {
    static func main() async {
        _ = NSApplication.shared
        do {
            for try await line in FileHandle.standardInput.bytes.lines {
                let parts = line.split(separator: " ")
                guard parts.count >= 2 else { return }
                let tag = String(parts[0]) + " "
                guard CGPreflightScreenCaptureAccess() || (parts[1] == "request" && CGRequestScreenCaptureAccess())
                else { send(tag + "permission"); continue }
                do {
                    let list = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
                    if parts[1] == "list" || parts[1] == "request" {
                        let screens = list.displays.map { $0.frame }
                        let sources = list.windows.compactMap { source($0, in: screens) }
                        send(tag + String(decoding: try JSONEncoder().encode(sources), as: UTF8.self))
                        continue
                    }
                    guard parts.count == 3, let id = CGWindowID(parts[1]), let pid = pid_t(parts[2]),
                          let window = list.windows.first(where: { $0.windowID == id }),
                          owner(of: window)?.processID == pid
                    else { send(tag + "gone"); continue }
                    send(tag + (try await snapshot(window, content: list)))
                } catch {
                    send(tag + (CGPreflightScreenCaptureAccess() ? "unavailable" : "permission"))
                }
            }
        } catch { return }
    }
}
