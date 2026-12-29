import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

/// An image handed to a background queue to encode. A CGImage is immutable, so sharing one
/// across threads is safe.
struct FrameImage: @unchecked Sendable {
    let image: CGImage
}

/// The file format a camera writes its frames in, from a command's `format` and `quality`.
struct FrameFormat: Sendable {
    let type: UTType
    /// JPEG quality, 0 to 1; PNG ignores it.
    let quality: Double

    var suffix: String { type == .png ? "png" : "jpg" }

    init(_ message: [String: Any]) throws {
        switch message["format"] as? String ?? "jpeg" {
        case "jpeg": type = .jpeg
        case "png": type = .png
        default: throw Failure(description: "a camera's format is jpeg or png")
        }
        let quality = number(message, "quality", default: 90)
        guard (0...100).contains(quality) else { throw Failure(description: "a camera's quality is 0 to 100") }
        self.quality = quality / 100
    }

    static let png = FrameFormat(type: .png, quality: 1)

    private init(type: UTType, quality: Double) {
        self.type = type
        self.quality = quality
    }

    func name(_ index: Int) -> String { String(format: "%06d.%@", index, suffix) }
}

/// The scale a camera writes its frames at, device pixels per point, from a command's
/// `scale`. The window is drawn at the display's backing scale, which the take cannot
/// choose (2 on a Retina display, 1 on most CI runners); a camera films at that scale and
/// resamples each frame it keeps to this one, so a take's frames have the size its
/// scenario asked for on any display.
struct OutputScale: Sendable {
    let scale: Double

    init(_ message: [String: Any], backing: Double) throws {
        let scale = number(message, "scale", default: backing)
        guard scale > 0, scale <= 4 else { throw Failure(description: "a camera's scale is above 0 and at most 4") }
        self.scale = scale
    }

    /// A length in points as whole output pixels.
    func pixels(_ points: Double) -> Int { Int((points * scale).rounded()) }
}

/// `image` drawn at `width` by `height` pixels with high-quality interpolation in its own
/// colour space, or `image` itself when it already has that size.
func resampled(_ image: CGImage, width: Int, height: Int) -> CGImage? {
    if image.width == width, image.height == height { return image }
    let space = image.colorSpace.flatMap { $0.model == .rgb ? $0 : nil } ?? CGColorSpace(name: CGColorSpace.sRGB)
    guard let space,
          let context = CGContext(
              data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: space,
              bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)
    else { return nil }
    context.interpolationQuality = .high
    context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
    return context.makeImage()
}

/// Encodes `image` into `url` as `format`; false when it could not be written.
func encode(_ image: CGImage, to url: URL, format: FrameFormat) -> Bool {
    guard let destination = CGImageDestinationCreateWithURL(url as CFURL, format.type.identifier as CFString, 1, nil)
    else { return false }
    let options: [CFString: Any] =
        format.type == .jpeg ? [kCGImageDestinationLossyCompressionQuality: format.quality] : [:]
    CGImageDestinationAddImage(destination, image, options as CFDictionary)
    return CGImageDestinationFinalize(destination)
}

/// The producer must reserve space before copying a changed frame. Once admission or a
/// write fails, no more frames are accepted and the take reports the first failure.
final class FrameWriter: @unchecked Sendable {
    private let byteLimit: Int
    private let frameLimit: Int
    private let queue: DispatchQueue
    private let group = DispatchGroup()
    private let lock = NSLock()
    private var pendingFrames = 0
    private var pendingBytes = 0
    private var firstError: String?

    /// Default limits hold ~0.5 s of 60 fps 2x Retina burst (32 x ~16 MB <= 512 MB) so
    /// smooth scrolls absorb transient JPEG encode spikes without unbounded memory growth.
    init(queue: DispatchQueue = DispatchQueue(label: "vidtk.frames", qos: .userInitiated, attributes: .concurrent),
         byteLimit: Int = 512 * 1024 * 1024,
         frameLimit: Int = 32) {
        self.queue = queue
        self.byteLimit = byteLimit
        self.frameLimit = frameLimit
    }

    var failure: String? { lock.withLock { firstError } }

    func note(_ error: String) {
        lock.withLock {
            if firstError == nil { firstError = error }
        }
    }

    /// Budget the source raster and any separate BGRA resampling buffer. Bail out before
    /// multiplying dimensions that can exceed the entire budget.
    private func cost(input: (width: Int, height: Int, rowBytes: Int), width: Int, height: Int) -> Int? {
        let limit = byteLimit
        guard input.rowBytes > 0, input.height > 0, input.rowBytes <= limit / input.height else { return nil }
        let source = input.rowBytes * input.height
        if input.width == width, input.height == height { return source }
        guard width > 0, height > 0, width <= limit / 4 else { return nil }
        let row = (width * 4 + 63) / 64 * 64
        guard row <= (limit - source) / height else { return nil }
        return source + row * height
    }

    /// Returns false on the first frame the take cannot keep. The closure runs immediately
    /// on the capture thread after reservation, while its source buffer is still locked.
    func write(input: (width: Int, height: Int, rowBytes: Int), to url: URL, format: FrameFormat,
               width: Int, height: Int, image: () -> CGImage?) -> Bool {
        let bytes = cost(input: input, width: width, height: height)
        let admitted = lock.withLock {
            guard firstError == nil else { return false }
            guard let bytes, pendingFrames < frameLimit, bytes <= byteLimit - pendingBytes else {
                firstError = "frame writer exceeded its limit of \(frameLimit) pending frames or \(byteLimit) raster bytes at \(url.lastPathComponent)"
                return false
            }
            group.enter()
            pendingFrames += 1
            pendingBytes += bytes
            return true
        }
        guard admitted, let bytes else { return false }
        guard let source = image() else {
            note("cannot copy \(url.lastPathComponent)")
            release(bytes)
            return false
        }
        let frame = FrameImage(image: source)
        queue.async {
            defer { self.release(bytes) }
            guard let image = resampled(frame.image, width: width, height: height) else {
                self.note("cannot resample a frame to \(width)x\(height)")
                return
            }
            if !encode(image, to: url, format: format) { self.note("cannot write \(url.path)") }
        }
        return true
    }

    private func release(_ bytes: Int) {
        lock.withLock {
            pendingFrames -= 1
            pendingBytes -= bytes
        }
        group.leave()
    }

    func finish() async -> [String] {
        await withCheckedContinuation { continuation in
            group.notify(queue: .global()) { continuation.resume() }
        }
        return failure.map { [$0] } ?? []
    }
}
