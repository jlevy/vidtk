import AppKit

extension Host {
    /// The window's title bar as AppKit draws it, traffic lights and title, rendered in this
    /// process at the backing scale, PNG-encoded with its pixel size. AppKit draws it active
    /// (`HostWindow._hasActiveAppearance`) although the host's app never is.
    func titleBarImage() -> (png: Data, width: Int, height: Int)? {
        guard let window, let frameView = window.contentView?.superview else { return nil }
        let titleBar = window.frame.height - window.contentRect(forFrameRect: window.frame).height
        let bounds = frameView.bounds
        let strip = NSRect(x: 0, y: frameView.isFlipped ? 0 : bounds.height - titleBar, width: bounds.width, height: titleBar)
        guard let bitmap = frameView.bitmapImageRepForCachingDisplay(in: strip) else { return nil }
        // While ScreenCaptureKit films the window, AppKit lays its sharing indicator over the
        // traffic lights (NSWindowSharingSessionRecipientIndicator, on macOS 26). No window
        // a person uses shows it, so it is hidden for the still and shown again after.
        let indicators = sharingIndicators(in: frameView).filter { !$0.isHidden }
        for indicator in indicators { indicator.isHidden = true }
        defer { for indicator in indicators { indicator.isHidden = false } }
        frameView.cacheDisplay(in: strip, to: bitmap)
        guard let png = bitmap.representation(using: .png, properties: [:]) else { return nil }
        return (png, bitmap.pixelsWide, bitmap.pixelsHigh)
    }

    /// The views in a window's frame whose class names it as the window-sharing indicator.
    private func sharingIndicators(in view: NSView) -> [NSView] {
        view.subviews.flatMap { child in
            String(describing: type(of: child)).hasPrefix("NSWindowSharing")
                ? [child] : sharingIndicators(in: child)
        }
    }

    /// Writes a title-bar still into a framed capture's directory, stamped with the wall
    /// clock, for the stage to show from that time on.
    func recordTitleBar() {
        guard let capture, capture.framed else { return }
        let name = String(format: "title-%03d.png", capture.titleBarCount)
        guard let image = titleBarImage() else {
            capture.addTitleBar(["error": "the title bar did not draw"])
            return
        }
        do {
            try image.png.write(to: capture.directory.appendingPathComponent(name))
            capture.addTitleBar(["wall_ms": wallMs(), "file": name, "width": image.width, "height": image.height])
        } catch {
            capture.addTitleBar(["error": error.localizedDescription])
        }
    }
}
