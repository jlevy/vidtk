// swift-tools-version:6.0
// vidtk's generic macOS host: one window holding a WKWebView, driven over stdin by the
// macOS backend (src/backends/macos/host.ts). docs/macos-host.md describes the protocol.
//
// vidtk ships these sources in its npm package and builds them with `swift build` on
// first use, into its user cache, never into the package (src/backends/macos/build.ts).
// The host has no dependencies, so the build reads nothing from the network.
import PackageDescription

let package = Package(
    name: "vidtk-macos-host",
    // 14 for the async WebKit and Foundation calls the host makes; the window camera
    // needs 14.4 (`SCShareableContent.currentProcess`) and checks for it when it starts.
    platforms: [.macOS(.v14)],
    targets: [
        .executableTarget(
            name: "vidtk-macos-host",
            path: "Sources/vidtk-macos-host"
        )
    ],
    swiftLanguageModes: [.v6]
)
