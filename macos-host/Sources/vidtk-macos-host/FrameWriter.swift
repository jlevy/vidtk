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

    func name(_ index: Int) -> String { String(format: "%06d.%@", index, suffix) }
}

/// Writes captured frames on a background queue, so encoding never holds up the next
/// frame or the page.
final class FrameWriter: @unchecked Sendable {
    private let queue = DispatchQueue(label: "vidtk.frames", qos: .userInitiated, attributes: .concurrent)
    private let group = DispatchGroup()
    private let lock = NSLock()
    private var errors: [String] = []

    func write(_ frame: FrameImage, to url: URL, format: FrameFormat) {
        queue.async(group: group) {
            guard let destination = CGImageDestinationCreateWithURL(url as CFURL, format.type.identifier as CFString, 1, nil)
            else {
                self.note("cannot create \(url.path)")
                return
            }
            let options: [CFString: Any] =
                format.type == .jpeg ? [kCGImageDestinationLossyCompressionQuality: format.quality] : [:]
            CGImageDestinationAddImage(destination, frame.image, options as CFDictionary)
            if !CGImageDestinationFinalize(destination) {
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
