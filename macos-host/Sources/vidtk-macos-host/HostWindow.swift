import AppKit

/// The host's window. It says it is key and main whatever the app's state, and takes only
/// the input the host gives it.
///
/// WebKit hands a page a pointer move with no button down only while the page is active
/// (`WebFrame::handleMouseEvent`; otherwise only the scrollbars see it), and it makes the
/// page active while the window is key (`PageClientImpl::isViewWindowActive`). A window is
/// really key only while its app is active, and an app started from a terminal or an agent
/// is refused activation; taking it with the deprecated call works, but steals the person's
/// focus for the length of a take and loses it when they click away. Claiming key needs
/// neither, so a take runs beside whatever the person is doing, and the person's real
/// pointer or keyboard over the window is dropped, so it never reaches a take.
final class HostWindow: NSWindow {
    /// A recording's content must keep the same point dimensions from the ready event
    /// through the last frame. Leave the native title bar and its controls in place.
    convenience init(recordingSize size: NSSize) {
        self.init(contentRect: NSRect(origin: .zero, size: size),
                  styleMask: [.titled, .closable, .miniaturizable],
                  backing: .buffered, defer: false)
        contentMinSize = size
        contentMaxSize = size
        collectionBehavior = [.fullScreenNone, .fullScreenDisallowsTiling]
    }

    func viewportError(expected: NSSize) -> String? {
        let content = contentRect(forFrameRect: frame).size
        let page = contentView?.bounds.size ?? .zero
        guard content != expected || page != expected else { return nil }
        return "recording viewport expected \(expected.width)x\(expected.height) points; "
            + "window content is \(content.width)x\(content.height), web view is \(page.width)x\(page.height)"
    }

    /// True while the host hands this window an event of its own.
    private var injecting = false
    /// Real input events the window dropped, which the take's receipt reports.
    private(set) var dropped = 0

    override var isKeyWindow: Bool { true }
    override var isMainWindow: Bool { true }
    /// AppKit draws a window's frame, its traffic lights coloured, as active only while its
    /// app is active, which the host never asks to be. This private hook is what the frame
    /// reads (`Host.titleBarImage`), so the frame looks as an app's window does in use.
    @objc func _hasActiveAppearance() -> Bool { true }
    @objc func _hasActiveAppearanceIgnoringKeyFocus() -> Bool { true }

    private static let input: Set<NSEvent.EventType> = [
        .mouseMoved, .leftMouseDown, .leftMouseUp, .leftMouseDragged, .rightMouseDown, .rightMouseUp,
        .rightMouseDragged, .otherMouseDown, .otherMouseUp, .otherMouseDragged, .scrollWheel, .keyDown, .keyUp,
        .flagsChanged, .mouseEntered, .mouseExited, .magnify, .swipe, .rotate, .gesture, .pressure,
    ]

    override func sendEvent(_ event: NSEvent) {
        if Self.input.contains(event.type), !injecting {
            dropped += 1
            return
        }
        super.sendEvent(event)
    }

    /// Hands the window an event the host made.
    func inject(_ event: NSEvent) {
        injecting = true
        defer { injecting = false }
        sendEvent(event)
    }
}
