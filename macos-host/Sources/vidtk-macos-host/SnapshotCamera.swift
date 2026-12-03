// The snapshot camera: `WKWebView.takeSnapshot` on a cadence. It needs no Screen Recording
// grant and sees the web content alone, but each snapshot is drawn by the page's own web
// process, so it slows the page it films; the window camera (WindowCamera.swift) does not.
import AppKit
@preconcurrency import WebKit

/// The snapshot camera's state while it films.
@MainActor
final class Film {
    let directory: URL
    let format: FrameFormat
    /// The scale frames are written at, resampled from the snapshot's backing scale.
    let output: OutputScale
    let interval: Double
    let afterScreenUpdates: Bool
    let writer = FrameWriter()
    var running = true
    var frames: [[String: Any]] = []
    var snapshots = 0
    var latencies: [Double] = []
    var finished: CheckedContinuation<Void, Never>?
    var stopped = false
    /// Why the loop stopped before it was asked to: a snapshot that failed. `stopFilm`
    /// reports it, and the take fails on it.
    var error: String?

    init(directory: URL, format: FrameFormat, output: OutputScale, fps: Double, afterScreenUpdates: Bool) {
        self.directory = directory
        self.format = format
        self.output = output
        interval = 1 / fps
        self.afterScreenUpdates = afterScreenUpdates
    }
}

extension Host {
    func startFilm(_ message: [String: Any], webView: WKWebView) throws -> Any? {
        guard film == nil else { throw Failure(description: "already filming") }
        guard let dir = message["dir"] as? String, dir.hasPrefix("/") else {
            throw Failure(description: "film needs an absolute dir")
        }
        let fps = number(message, "fps", default: 60)
        guard fps > 0, fps <= 240 else { throw Failure(description: "film's fps is above 0 and at most 240") }
        let directory = URL(fileURLWithPath: dir)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let film = Film(
            directory: directory, format: try FrameFormat(message),
            output: try OutputScale(message, backing: Double(webView.window?.backingScaleFactor ?? 1)), fps: fps,
            afterScreenUpdates: message["afterScreenUpdates"] as? Bool ?? true)
        self.film = film
        Task { @MainActor in await self.filmLoop(film, webView: webView) }
        return nil
    }

    /// Snapshots the page on a fixed cadence, or as fast as snapshots return when that is
    /// slower, and writes each one that differs from the one before. A frame is shown from
    /// when its snapshot returned: the page was in that state no later than then. A snapshot
    /// is drawn at the backing scale and written at the film's output scale.
    func filmLoop(_ film: Film, webView: WKWebView) async {
        var previous: Data?
        var due = Date().timeIntervalSince1970
        let configuration = WKSnapshotConfiguration()
        configuration.afterScreenUpdates = film.afterScreenUpdates
        let width = film.output.pixels(webView.bounds.width)
        let height = film.output.pixels(webView.bounds.height)
        filming: while film.running && film.writer.failure == nil {
            let requested = wallMs()
            let image: NSImage
            do {
                image = try await webView.takeSnapshot(configuration: configuration)
            } catch {
                film.error = "a snapshot failed: \(error.localizedDescription)"
                break filming
            }
            guard let cg = image.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
                film.error = "a snapshot had no image"
                break filming
            }
            let returned = wallMs()
            film.snapshots += 1
            film.latencies.append(returned - requested)
            let pixels = cg.dataProvider?.data as Data?
            if pixels == nil || pixels != previous {
                previous = pixels
                let index = film.frames.count
                let name = film.format.name(index)
                let kept = film.writer.write(
                    input: (cg.width, cg.height, cg.bytesPerRow), to: film.directory.appendingPathComponent(name),
                    format: film.format, width: width, height: height) { cg }
                guard kept else { break filming }
                film.frames.append([
                    "index": index, "wall_ms": returned, "requested_ms": requested, "file": name,
                    "width": width, "height": height,
                ])
            }
            due += film.interval
            let wait = due - Date().timeIntervalSince1970
            if wait > 0 {
                try? await Task.sleep(for: .seconds(wait))
            } else {
                due = Date().timeIntervalSince1970
            }
        }
        film.stopped = true
        film.finished?.resume()
        film.finished = nil
    }

    func stopFilm() async throws -> Any? {
        guard let film else { throw Failure(description: "not filming") }
        film.running = false
        if !film.stopped {
            await withCheckedContinuation { film.finished = $0 }
        }
        let errors = await film.writer.finish()
        self.film = nil
        let sorted = film.latencies.sorted()
        return [
            "frames": film.frames, "snapshots": film.snapshots, "errors": errors,
            "error": (film.error as Any?) ?? NSNull(),
            "latency_ms": [
                "min": sorted.first ?? 0, "median": sorted.isEmpty ? 0 : sorted[sorted.count / 2],
                "max": sorted.last ?? 0,
            ],
        ]
    }
}
