// vidtk's generic macOS host: a window holding a WKWebView, held open and driven over
// stdin by vidtk's macOS backend (src/backends/macos/host.ts).
//
//   vidtk-macos-host WIDTHxHEIGHT light|dark [-AppleAccentColor 4 -AppleAquaColorVariant 1]
//
// The window's content is WIDTH x HEIGHT points in the given theme. Arguments after the
// theme that start with `-` are AppKit argument-domain defaults, pairs of `-Key value`,
// which hold for this process alone: the backend pins the accent colour with them so a
// video looks the same on any Mac. Commands arrive one JSON object a line on stdin and are
// answered one line each on stdout; docs/macos-host.md has the protocol. Closing stdin
// ends the process.
//
// Ported from Metabrowser's WebKit gate (`apps/macos/webkit-gate/driver/Drive.swift` and
// `WebKitDriver.swift`) with everything Metabrowser's own removed: the page here is a
// plain WKWebView with a fresh, non-persistent data store, and every navigation is allowed.
import AppKit

/// What the command line asks for: the content size and the theme.
struct HostOptions {
    enum Theme: String { case light, dark }

    let size: NSSize
    let theme: Theme

    static let usage = "usage: vidtk-macos-host WIDTHxHEIGHT light|dark [-Default value ...]"

    init(_ arguments: [String]) throws {
        guard arguments.count >= 2 else { throw Failure(description: Self.usage) }
        let parts = arguments[0].split(separator: "x").compactMap { Int($0) }
        guard parts.count == 2, parts[0] > 0, parts[1] > 0 else {
            throw Failure(description: "\(Self.usage): the size \(arguments[0]) is not WIDTHxHEIGHT")
        }
        guard let theme = Theme(rawValue: arguments[1]) else {
            throw Failure(description: "\(Self.usage): the theme \(arguments[1]) is not light or dark")
        }
        // The rest are `-Key value` defaults, which NSUserDefaults reads for itself.
        var rest = arguments.dropFirst(2)
        while let key = rest.first {
            guard key.hasPrefix("-"), rest.count >= 2 else {
                throw Failure(description: "\(Self.usage): \(key) is not a -Key value default")
            }
            rest = rest.dropFirst(2)
        }
        size = NSSize(width: parts[0], height: parts[1])
        self.theme = theme
    }
}

@main
@MainActor
enum Entry {
    static func main() {
        let options: HostOptions
        do {
            options = try HostOptions(Array(CommandLine.arguments.dropFirst()))
        } catch {
            fail(String(describing: error))
        }
        let app = NSApplication.shared
        app.setActivationPolicy(.regular)
        // No App Nap while a take runs, whatever covers the window.
        let activity = ProcessInfo.processInfo.beginActivity(
            options: [.userInitiated, .latencyCritical], reason: "vidtk is filming a take")
        let host = Host(options: options)
        // NSApplication holds its delegate weakly, so the host is kept for the run here.
        withExtendedLifetime(host) {
            app.delegate = host
            app.run()
        }
        ProcessInfo.processInfo.endActivity(activity)
    }
}
