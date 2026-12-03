import AppKit

/// Exercise AppKit's actual title-bar zoom action without showing or activating a window.
@main
@MainActor
enum ViewportTest {
    static func main() {
        _ = NSApplication.shared
        let size = NSSize(width: 640, height: 400)
        let window = HostWindow(recordingSize: size)
        window.contentView = NSView(frame: NSRect(origin: .zero, size: size))
        precondition(window.styleMask.contains(.titled) && !window.styleMask.contains(.resizable))
        precondition(window.contentMinSize == size && window.contentMaxSize == size)
        precondition(window.collectionBehavior.contains(.fullScreenNone))
        precondition(window.collectionBehavior.contains(.fullScreenDisallowsTiling))
        window.performZoom(nil)
        precondition(window.viewportError(expected: size) == nil)
        let titleHeight = window.frame.height - window.contentRect(forFrameRect: window.frame).height
        precondition(titleHeight > 0)

        // A view can still be changed directly by code, bypassing AppKit's resizing UI.
        window.contentView!.setBoundsSize(NSSize(width: 2056, height: 613))
        let error = window.viewportError(expected: size)
        precondition(error?.contains("640.0x400.0") == true && error?.contains("2056.0x613.0") == true)
    }
}
