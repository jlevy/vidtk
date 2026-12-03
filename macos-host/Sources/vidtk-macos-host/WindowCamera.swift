// The window camera: ScreenCaptureKit filming the host's own window, what the window server
// composited, as the person would see it. It costs the page nothing it draws, unlike the
// snapshot camera. The window is the host process's own, which ScreenCaptureKit lets a
// process film with no Screen Recording grant (`SCShareableContent.currentProcess`,
// macOS 14.4).
import AppKit
import CoreMedia
@preconcurrency import ScreenCaptureKit

/// The window camera's state while it films. A frame arrives at about the display's rate
/// whether or not the window changed, with the time it was presented; one whose pixels
/// equal the frame before's is counted and not written, and the rest are written on a
/// background queue.
final class WindowCapture: NSObject, SCStreamOutput, SCStreamDelegate, @unchecked Sendable {
    let directory: URL
    let format: FrameFormat
    /// The scale frames and title-bar stills are written at, and the frames' pixel size.
    let output: OutputScale
    let width: Int
    let height: Int
    let writer = FrameWriter()
    /// The wall clock minus the host-time clock a sample's presentation time is on, seconds.
    let wallAhead: Double
    let queue = DispatchQueue(label: "vidtk.capture", qos: .userInteractive)
    private let lock = NSLock()
    private var frames: [[String: Any]] = []
    private var previous: Data?
    private var previousMs: Double?
    private var delivered = 0
    private var repeats = 0
    private var idle = 0
    private var largestGapMs = 0.0
    private var stopError: String?
    private var titleBars: [[String: Any]] = []
    var stream: SCStream?
    /// Whether the take wants the window's frame, so title-bar stills are written.
    let framed: Bool

    init(directory: URL, format: FrameFormat, output: OutputScale, content: CGSize, framed: Bool) {
        self.directory = directory
        self.format = format
        self.output = output
        width = output.pixels(content.width)
        height = output.pixels(content.height)
        self.framed = framed
        wallAhead = Date().timeIntervalSince1970 - CMClockGetTime(CMClockGetHostTimeClock()).seconds
    }

    func addTitleBar(_ entry: [String: Any]) { lock.withLock { titleBars.append(entry) } }
    var titleBarCount: Int { lock.withLock { titleBars.count } }

    func stream(_ stream: SCStream, didOutputSampleBuffer sample: CMSampleBuffer, of outputType: SCStreamOutputType) {
        guard outputType == .screen, sample.isValid,
              let attachments = CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: false)
                as? [[SCStreamFrameInfo: Any]],
              let raw = attachments.first?[.status] as? Int, let status = SCFrameStatus(rawValue: raw)
        else { return }
        guard writer.failure == nil else { return }
        guard status == .complete else {
            lock.withLock { idle += 1 }
            return
        }
        guard let pixels = sample.imageBuffer, CVPixelBufferLockBaseAddress(pixels, .readOnly) == kCVReturnSuccess else {
            writer.note("cannot lock the window frame's pixels")
            return
        }
        defer { CVPixelBufferUnlockBaseAddress(pixels, .readOnly) }
        guard let base = CVPixelBufferGetBaseAddress(pixels) else {
            writer.note("the window frame has no pixels")
            return
        }
        let input = (width: CVPixelBufferGetWidth(pixels), height: CVPixelBufferGetHeight(pixels),
                     rowBytes: CVPixelBufferGetBytesPerRow(pixels))
        let size = input.rowBytes * input.height
        let presented = (CMSampleBufferGetPresentationTimeStamp(sample).seconds + wallAhead) * 1000
        lock.withLock {
            delivered += 1
            if let previousMs { largestGapMs = max(largestGapMs, presented - previousMs) }
            previousMs = presented
        }
        // Sample callbacks use one serial queue. Compare against the previous changed frame
        // in place: a repeat needs neither a reservation nor a copy of the system buffer.
        if let previous, previous.count == size,
           previous.withUnsafeBytes({ memcmp($0.baseAddress!, base, size) == 0 }) {
            lock.withLock { repeats += 1 }
            return
        }
        let index = lock.withLock { frames.count }
        let name = format.name(index)
        let kept = writer.write(input: input, to: directory.appendingPathComponent(name), format: format,
                                width: width, height: height) {
            let data = Data(bytes: base, count: size)
            previous = data
            return CopiedPixels(data: data, width: input.width, height: input.height, bytesPerRow: input.rowBytes).image()
        }
        if kept {
            lock.withLock {
                frames.append(["index": index, "wall_ms": presented, "file": name, "width": width, "height": height])
            }
        }
    }

    func stream(_ stream: SCStream, didStopWithError error: any Error) {
        lock.withLock { stopError = error.localizedDescription }
    }

    func result(errors: [String]) -> [String: Any] {
        lock.withLock {
            [
                "frames": frames, "delivered": delivered, "repeats": repeats, "idle": idle,
                "largest_gap_ms": largestGapMs, "title_bars": titleBars,
                "errors": errors + (stopError.map { [$0] } ?? []),
            ]
        }
    }
}

/// A frame's BGRA pixels, copied out of ScreenCaptureKit's buffer.
struct CopiedPixels {
    let data: Data
    let width: Int
    let height: Int
    let bytesPerRow: Int

    func image() -> CGImage? {
        guard let provider = CGDataProvider(data: data as CFData), let space = CGColorSpace(name: CGColorSpace.sRGB)
        else { return nil }
        let info = CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedFirst.rawValue).union(.byteOrder32Little)
        return CGImage(
            width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: bytesPerRow,
            space: space, bitmapInfo: info, provider: provider, decode: nil, shouldInterpolate: false,
            intent: .defaultIntent)
    }
}

extension Host {
    /// Starts filming the window's content below the title bar at its backing scale, and
    /// writes each frame it keeps resampled to the command's `scale` (`OutputScale`), so a
    /// frame has the same size and origin as the snapshot camera's and Chrome's. With
    /// `frame`, it also writes a still of the title bar (`titleBarImage`) now and each time
    /// the title changes, for the stage to draw the window's frame from.
    ///
    /// The window is not filmed whole: while ScreenCaptureKit films a window, macOS draws its
    /// sharing indicator where the traffic lights are, which no real window shows.
    func startCapture(_ message: [String: Any]) async throws -> Any? {
        guard capture == nil, let window else { throw Failure(description: "already capturing, or no window") }
        guard #available(macOS 14.4, *) else {
            throw Failure(description: "the window camera needs macOS 14.4 or later; the snapshot camera does not")
        }
        guard let dir = message["dir"] as? String, dir.hasPrefix("/") else {
            throw Failure(description: "capture needs an absolute dir")
        }
        let fps = number(message, "fps", default: 60)
        guard fps > 0, fps <= 240 else { throw Failure(description: "capture's fps is above 0 and at most 240") }
        let format = try FrameFormat(message)
        let output = try OutputScale(message, backing: window.backingScaleFactor)
        let directory = URL(fileURLWithPath: dir)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let content = try await SCShareableContent.currentProcess
        guard let shared = content.windows.first(where: { $0.windowID == CGWindowID(window.windowNumber) }) else {
            throw Failure(description: "ScreenCaptureKit does not offer the host's window")
        }
        let filter = SCContentFilter(desktopIndependentWindow: shared)
        let configuration = SCStreamConfiguration()
        let frame = window.frame
        let contentSize = window.contentRect(forFrameRect: frame).size
        let titleBar = frame.height - contentSize.height
        let backing = Double(filter.pointPixelScale)
        configuration.sourceRect = CGRect(x: 0, y: titleBar, width: contentSize.width, height: contentSize.height)
        configuration.width = Int((contentSize.width * backing).rounded())
        configuration.height = Int((contentSize.height * backing).rounded())
        configuration.minimumFrameInterval = CMTime(seconds: 1 / fps, preferredTimescale: 600_000)
        configuration.pixelFormat = kCVPixelFormatType_32BGRA
        configuration.colorSpaceName = CGColorSpace.sRGB
        configuration.showsCursor = false
        configuration.ignoreShadowsSingleWindow = true
        configuration.queueDepth = 8
        let capture = WindowCapture(
            directory: directory, format: format, output: output, content: contentSize,
            framed: message["frame"] as? Bool ?? false)
        let stream = SCStream(filter: filter, configuration: configuration, delegate: capture)
        try stream.addStreamOutput(capture, type: .screen, sampleHandlerQueue: capture.queue)
        try await stream.startCapture()
        capture.stream = stream
        self.capture = capture
        recordTitleBar()
        return [
            "width": capture.width, "height": capture.height, "scale": output.scale, "backing_scale": backing,
            "title_bar_points": titleBar,
        ]
    }

    func stopCapture() async throws -> Any? {
        guard let capture else { throw Failure(description: "not capturing") }
        self.capture = nil
        do {
            try await capture.stream?.stopCapture()
        } catch {
            capture.writer.note("could not stop the window stream: \(error.localizedDescription)")
        }
        // Let the sample queue hand over anything already delivered before reading.
        await withCheckedContinuation { continuation in capture.queue.async { continuation.resume() } }
        let errors = await capture.writer.finish()
        return capture.result(errors: errors)
    }
}
