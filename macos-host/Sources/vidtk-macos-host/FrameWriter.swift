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

/// Writes captured frames on a background queue, so resampling and encoding never hold up
/// the next frame or the page.
final class FrameWriter: @unchecked Sendable {
    private let queue = DispatchQueue(label: "vidtk.frames", qos: .userInitiated, attributes: .concurrent)
    private let group = DispatchGroup()
    private let lock = NSLock()
    private var errors: [String] = []

    /// Writes `frame` into `url` at `width` by `height` pixels.
    func write(_ frame: FrameImage, to url: URL, format: FrameFormat, width: Int, height: Int) {
        queue.async(group: group) {
            guard let image = resampled(frame.image, width: width, height: height) else {
                self.note("cannot resample a frame to \(width)x\(height)")
                return
            }
            if !encode(image, to: url, format: format) {
                self.note("cannot write \(url.path)")
            }
        }
    }

    private func note(_ error: String) {
        lock.withLock { errors.append(error) }
    }

    /// Waits for every write to finish and returns the errors.
    func finish() async -> [String] {
        await withCheckedContinuation { continuation in
            group.notify(queue: .global()) { continuation.resume() }
        }
        return lock.withLock { errors }
    }
}
