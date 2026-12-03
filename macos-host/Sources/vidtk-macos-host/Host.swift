import AppKit
@preconcurrency import WebKit

/// The window, its web view, and the protocol: commands in on stdin, one reply line each on
/// stdout, matched by `id` (docs/macos-host.md).
///
/// Input is in-process: each event is an NSEvent made here and handed to the web view (a
/// press, a release, or a move) or to the window (a key or a wheel turn's view), so WebKit
/// makes trusted DOM events from it. Nothing is posted to the system's event stream, so no
/// Accessibility grant is needed, the real pointer never moves, and the app never takes
/// focus: the window says it is key (`HostWindow`), which is all WebKit asks before it
/// hands a page a move.
@MainActor
final class Host: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate {
    let options: HostOptions
    private(set) var window: HostWindow?
    private(set) var webView: WKWebView?
    private var occlusionDetectionDisabled = false
    // Input state: the left button, and the number of the last event made.
    var buttonDown = false
    var eventNumber = 0
    // The cameras while they film.
    var film: Film?
    var capture: WindowCapture?
    private var titleWatch: NSKeyValueObservation?
    private var viewportFailure: String?
    /// The `navigate` command waiting on its load.
    private var navigated: CheckedContinuation<Void, any Error>?

    /// WebKit's own entry for a pointer move, from its testing interface (WKWebViewMac.mm):
    /// WKWebView has no `mouseMoved(with:)` of its own, since its moves arrive through a
    /// tracking area's observer, so a move handed to the view by the public method goes
    /// nowhere. The host checks it exists when it starts.
    static let simulateMouseMove = Selector(("_simulateMouseMove:"))

    init(options: HostOptions) {
        self.options = options
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let configuration = WKWebViewConfiguration()
        // A fresh store per run, so no take starts with another's cookies, storage, or
        // HTTP cache.
        configuration.websiteDataStore = .nonPersistent()
        let webView = WKWebView(frame: .zero, configuration: configuration)
        guard webView.responds(to: Self.simulateMouseMove) else {
            fail("this WebKit has no _simulateMouseMove:, which the host's pointer moves need")
        }
        // The page keeps its frames and timers when other windows or the lock screen cover
        // this one, as Chrome's --disable-backgrounding-occluded-windows keeps a page's.
        // WebKit SPI; the window is also kept above others (below).
        if webView.responds(to: Selector(("_setWindowOcclusionDetectionEnabled:"))) {
            webView.setValue(false, forKey: "windowOcclusionDetectionEnabled")
            occlusionDetectionDisabled = true
        }
        webView.navigationDelegate = self
        webView.uiDelegate = self

        let window = HostWindow(recordingSize: options.size)
        window.isReleasedWhenClosed = false
        window.contentView = webView
        // Keys go to the window, which hands them to its first responder: the web view.
        window.initialFirstResponder = webView
        window.makeFirstResponder(webView)
        window.appearance = NSAppearance(named: options.theme == .dark ? .darkAqua : .aqua)
        // Above other windows, so the page is never occluded and WebKit never throttles it.
        window.level = .floating
        if let screen = NSScreen.main {
            let visible = screen.visibleFrame
            window.setFrameTopLeftPoint(NSPoint(x: visible.minX, y: visible.maxY))
        }
        window.title = ""
        // Shown without activating the app: a take runs beside whatever the person is doing.
        window.orderFrontRegardless()
        self.window = window
        self.webView = webView

        if let error = window.viewportError(expected: options.size) { fail(error) }
        // A window-manager or programmatic geometry change can bypass the resize controls.
        // Latch any observed drift, even if the original dimensions return before stop.
        let center = NotificationCenter.default
        webView.postsFrameChangedNotifications = true
        webView.postsBoundsChangedNotifications = true
        center.addObserver(self, selector: #selector(viewportChanged), name: NSView.frameDidChangeNotification, object: webView)
        center.addObserver(self, selector: #selector(viewportChanged), name: NSView.boundsDidChangeNotification, object: webView)
        center.addObserver(self, selector: #selector(viewportChanged), name: NSWindow.didResizeNotification, object: window)

        // The title bar shows the page's title, which the window camera films with the
        // window's frame.
        titleWatch = webView.observe(\.title, options: [.new]) { [weak self] _, _ in
            Task { @MainActor in self?.titleChanged() }
        }
        emit([
            "event": "ready", "engine": engineFacts(), "backing_scale": window.backingScaleFactor,
            "pid": Int(ProcessInfo.processInfo.processIdentifier),
            "content": ["width": webView.bounds.width, "height": webView.bounds.height],
            "title_bar_points": window.frame.height - window.contentRect(forFrameRect: window.frame).height,
        ])
        Thread.detachNewThread { [weak self] in
            while let line = readLine() {
                Task { @MainActor in await self?.command(line) }
            }
            Task { @MainActor in exit(0) }
        }
    }

    /// The window's title: the page's, or its address's host while it has none.
    private func titleChanged() {
        guard let window, let webView else { return }
        let title = webView.title ?? ""
        window.title = title.isEmpty ? (webView.url?.host() ?? "") : title
        recordTitleBar()
    }

    /// Tells the web view its window became key and main, as AppKit does when one does, so
    /// WebKit reads `isKeyWindow` again, finds the claim, and makes the page active. A new
    /// document's page starts from what WebKit last read, so each load is followed by this.
    private func announceKey() {
        guard let window else { return }
        NotificationCenter.default.post(name: NSWindow.didBecomeKeyNotification, object: window)
        NotificationCenter.default.post(name: NSWindow.didBecomeMainNotification, object: window)
    }

    @objc private func viewportChanged(_ notification: Notification) {
        _ = checkViewport()
    }

    private func checkViewport() -> String? {
        if viewportFailure == nil { viewportFailure = window?.viewportError(expected: options.size) }
        if let error = viewportFailure {
            capture?.writer.note(error)
            film?.writer.note(error)
        }
        return viewportFailure
    }

    // MARK: The protocol

    func command(_ line: String) async {
        guard let data = line.data(using: .utf8),
              let message = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        else {
            // Its id, when one can be read, so the command that sent the line fails now.
            var reply: [String: Any] = ["id": NSNull(), "ok": false, "error": "not a JSON object: \(line.prefix(200))"]
            if let id = unreadableLineId(line) {
                reply["id"] = id
            }
            emit(reply)
            return
        }
        let id = message["id"] ?? NSNull()
        do {
            let value = try await perform(message)
            // Geometry can change while navigation, capture start, or the final drain awaits.
            if let error = checkViewport() { throw Failure(description: error) }
            emit(["id": id, "ok": true, "value": value ?? NSNull()])
        } catch {
            emit(["id": id, "ok": false, "error": String(describing: error)])
        }
    }

    func perform(_ message: [String: Any]) async throws -> Any? {
        guard let webView, let window else { throw Failure(description: "no window") }
        let op = message["op"] as? String ?? ""
        // A failing camera or viewport still needs to drain its accepted frames on stop.
        let viewportError = checkViewport()
        if op != "stopFilm", op != "stopCapture",
           let error = viewportError ?? capture?.writer.failure ?? film?.writer.failure {
            throw Failure(description: error)
        }
        switch op {
        case "addScript":
            guard let source = message["source"] as? String else { throw Failure(description: "addScript needs a source") }
            webView.configuration.userContentController.addUserScript(
                WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true))
            return nil
        case "navigate":
            guard let text = message["url"] as? String, let url = URL(string: text), url.scheme != nil else {
                throw Failure(description: "navigate needs an absolute url")
            }
            try await load(url, in: webView)
            announceKey()
            return nil
        case "eval":
            // JSON across the boundary, so a value arrives as the page made it: WebKit's own
            // conversion turns a whole number into a double and drops undefined in arrays.
            guard let expression = message["expression"] as? String else {
                throw Failure(description: "eval needs an expression")
            }
            do {
                let value = try await webView.callAsyncJavaScript(
                    "const value = await (\(expression)); return value === undefined ? null : JSON.stringify(value);",
                    arguments: [:], in: nil, contentWorld: .page)
                return value as? String
            } catch let error as NSError where error.domain == WKError.errorDomain {
                // The exception's own message, which the error's description leaves in its userInfo.
                let thrown = error.userInfo["WKJavaScriptExceptionMessage"] as? String
                throw Failure(description: thrown.map { "the page threw: \($0)" } ?? error.localizedDescription)
            }
        case "mouse":
            try mouse(message, in: window, webView: webView)
            return nil
        case "wheel":
            try wheel(message, webView: webView)
            return nil
        case "key":
            try key(message, in: window)
            return nil
        case "screenshot":
            let image = try await webView.takeSnapshot(configuration: nil)
            guard let tiff = image.tiffRepresentation, let bitmap = NSBitmapImageRep(data: tiff),
                  let png = bitmap.representation(using: .png, properties: [:])
            else { throw Failure(description: "the snapshot did not encode") }
            return png.base64EncodedString()
        case "state":
            return [
                "app_active": NSApp.isActive, "dropped": window.dropped,
                "first_responder": window.firstResponder.map { String(describing: type(of: $0)) } ?? "",
                "occlusion_visible": window.occlusionState.contains(.visible),
                "web_process_pid": webProcessIdentifier(webView),
            ]
        case "film":
            return try startFilm(message, webView: webView)
        case "stopFilm":
            return try await stopFilm()
        case "capture":
            return try await startCapture(message)
        case "stopCapture":
            return try await stopCapture()
        default:
            throw Failure(description: "unknown op \(op)")
        }
    }

    // MARK: Loading

    /// Loads `url` and returns once its document has loaded, so no script runs in the one it
    /// replaces, or throws the load's error.
    private func load(_ url: URL, in webView: WKWebView) async throws {
        // A `navigate` still waiting is answered first: its load was replaced.
        navigated?.resume(throwing: Failure(description: "another navigate replaced this one"))
        navigated = nil
        try await withCheckedThrowingContinuation { continuation in
            navigated = continuation
            webView.load(URLRequest(url: url))
        }
    }

    private func finishLoad(_ error: (any Error)?) {
        guard let waiting = navigated else { return }
        navigated = nil
        if let error {
            waiting.resume(throwing: Failure(description: "load failed: \(error.localizedDescription)"))
        } else {
            waiting.resume()
        }
    }

    /// Whether `error` is the cancellation of a load another one replaced, as when a page
    /// redirects itself while it loads; the load that replaced it is the one waited on.
    private func replaced(_ error: any Error) -> Bool {
        let error = error as NSError
        return error.domain == NSURLErrorDomain && error.code == NSURLErrorCancelled
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        finishLoad(nil)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) {
        if !replaced(error) {
            finishLoad(error)
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error) {
        if !replaced(error) {
            finishLoad(error)
        }
    }

    /// A page that opens a window gets none: the host films one window.
    func webView(
        _ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        nil
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        fail("the web content process terminated")
    }

    func engineFacts() -> [String: Any] {
        let webKit = Bundle(for: WKWebView.self)
        let os = ProcessInfo.processInfo.operatingSystemVersion
        return [
            "name": "WKWebView",
            "webkit_bundle_version": webKit.infoDictionary?["CFBundleVersion"] as? String ?? "",
            "macos": "\(os.majorVersion).\(os.minorVersion).\(os.patchVersion)",
            "occlusion_detection_disabled": occlusionDetectionDisabled,
        ]
    }
}

/// The pid of the web view's web content process (WebKit's `_webProcessIdentifier`), or 0
/// when this WebKit has none or no page has started one. The take's privacy check counts
/// a request that process makes as the take's.
@MainActor
func webProcessIdentifier(_ webView: WKWebView) -> Int {
    guard webView.responds(to: NSSelectorFromString("_webProcessIdentifier")) else { return 0 }
    return (webView.value(forKey: "_webProcessIdentifier") as? NSNumber)?.intValue ?? 0
}
