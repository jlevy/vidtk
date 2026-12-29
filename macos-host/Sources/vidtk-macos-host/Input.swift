import AppKit
import WebKit

/// The modifier flags a command names, from its `modifiers` list.
func modifierFlags(_ message: [String: Any]) throws -> NSEvent.ModifierFlags {
    var flags: NSEvent.ModifierFlags = []
    for name in message["modifiers"] as? [String] ?? [] {
        switch name {
        case "shift": flags.insert(.shift)
        case "control": flags.insert(.control)
        case "option": flags.insert(.option)
        case "command": flags.insert(.command)
        default: throw Failure(description: "unknown modifier \(name)")
        }
    }
    return flags
}

extension Host {
    /// A press, release, or move of the left button at a point in the page's CSS pixels,
    /// which are the web view's points at a page zoom of 1.
    func mouse(_ message: [String: Any], in window: NSWindow, webView: WKWebView) throws {
        let point = webView.convert(NSPoint(x: number(message, "x"), y: number(message, "y")), to: nil)
        let kind: NSEvent.EventType
        switch message["type"] as? String {
        case "down": kind = .leftMouseDown
        case "up": kind = .leftMouseUp
        case "moved": kind = buttonDown ? .leftMouseDragged : .mouseMoved
        default: throw Failure(description: "a mouse command's type is down, up, or moved")
        }
        if kind == .leftMouseDown { buttonDown = true }
        if kind == .leftMouseUp { buttonDown = false }
        eventNumber += 1
        guard let event = NSEvent.mouseEvent(
            with: kind, location: point, modifierFlags: try modifierFlags(message),
            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil,
            eventNumber: eventNumber, clickCount: kind == .mouseMoved || kind == .leftMouseDragged ? 0 : 1,
            pressure: kind == .leftMouseDown || kind == .leftMouseDragged ? 1 : 0)
        else { throw Failure(description: "could not make a mouse event") }
        // Straight to the web view: AppKit treats a press in a window of an app that is not
        // active as the click that activates it, and does not pass it on.
        switch kind {
        case .leftMouseDown: webView.mouseDown(with: event)
        case .leftMouseUp: webView.mouseUp(with: event)
        case .leftMouseDragged: webView.mouseDragged(with: event)
        default: webView.perform(Self.simulateMouseMove, with: event)
        }
    }

    /// A wheel turn of `deltaX` and `deltaY` CSS pixels over a point, as a trackpad's pixel
    /// scroll.
    func wheel(_ message: [String: Any], webView: WKWebView) throws {
        let x = number(message, "x")
        let y = number(message, "y")
        guard webView.window != nil,
              let cg = CGEvent(
                  scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 2,
                  wheel1: Int32(-number(message, "deltaY").rounded()),
                  wheel2: Int32(-number(message, "deltaX").rounded()), wheel3: 0)
        else { throw Failure(description: "could not make a wheel event") }
        cg.flags = CGEventFlags(rawValue: UInt64(try modifierFlags(message).rawValue))
        // A CGEvent made with no source carries no time, and WebKit gives the page's wheel
        // event the NSEvent's: without this, every wheel event's `timeStamp` was 0, the
        // document's start, and a scroll's latency read as seconds. Nanoseconds since boot,
        // the clock NSEvent's `timestamp` (seconds) is on, as the presses and keys carry.
        cg.timestamp = CGEventTimestamp(ProcessInfo.processInfo.systemUptime * 1e9)
        // An NSEvent made from a CGEvent names no window, and its locationInWindow is the
        // CGEvent's global location, flipped to a bottom-left origin. WebKit reads the point
        // in its window from locationInWindow, so the global location is the point in the
        // window, flipped, wherever the window is. (One that names its window, through
        // CGEvent fields, takes its point from a window-local field no API sets.)
        let inWindow = webView.convert(NSPoint(x: x, y: y), to: nil)
        let height = NSScreen.screens.first?.frame.height ?? 0
        cg.location = CGPoint(x: inWindow.x, y: height - inWindow.y)
        guard let event = NSEvent(cgEvent: cg) else { throw Failure(description: "could not wrap a wheel event") }
        let landed = webView.convert(event.locationInWindow, from: nil)
        guard abs(landed.x - x) < 1, abs(landed.y - y) < 1 else {
            throw Failure(description: "a wheel event meant for \(x),\(y) would land at \(landed.x),\(landed.y)")
        }
        webView.scrollWheel(with: event)
    }

    /// Virtual key codes of standalone modifier keys, which AppKit delivers as `flagsChanged`.
    private static let modifierKeyCodes: Set<Int> = [0x37, 0x38, 0x3a, 0x3b, 0x3c, 0x3d, 0x3e]

    /// A key down or up: `keyCode` is the Mac virtual key code, `characters` what the key
    /// types with the modifiers held, and `ignoring` what it types without them.
    func key(_ message: [String: Any], in window: HostWindow) throws {
        let kind: NSEvent.EventType
        switch message["type"] as? String {
        case "down": kind = .keyDown
        case "up": kind = .keyUp
        default: throw Failure(description: "a key command's type is down or up")
        }
        guard let code = message["keyCode"] as? Int, (0...0x7f).contains(code) else {
            throw Failure(description: "a key command needs a Mac virtual keyCode")
        }
        let flags = try modifierFlags(message)
        if Self.modifierKeyCodes.contains(code) {
            guard let cg = CGEvent(
                keyboardEventSource: nil,
                virtualKey: CGKeyCode(code),
                keyDown: kind == .keyDown)
            else { throw Failure(description: "could not make a modifier key event") }
            cg.type = .flagsChanged
            cg.flags = CGEventFlags(rawValue: UInt64(flags.rawValue))
            cg.timestamp = CGEventTimestamp(ProcessInfo.processInfo.systemUptime * 1e9)
            guard let event = NSEvent(cgEvent: cg) else {
                throw Failure(description: "could not wrap a modifier key event")
            }
            window.inject(event)
            return
        }
        eventNumber += 1
        guard let event = NSEvent.keyEvent(
            with: kind, location: .zero, modifierFlags: flags,
            timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil,
            characters: message["characters"] as? String ?? "",
            charactersIgnoringModifiers: message["ignoring"] as? String ?? "", isARepeat: false,
            keyCode: UInt16(code))
        else { throw Failure(description: "could not make a key event") }
        // Through the window, which hands a key to its first responder, the web view.
        window.inject(event)
    }
}
