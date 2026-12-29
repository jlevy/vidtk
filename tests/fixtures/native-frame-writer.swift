import CoreGraphics
import Foundation

/// Keep the encoder paused until each changed frame has either been admitted or refused.
@main
enum FrameWriterTest {
    static func main() async throws {
        let directory = URL(fileURLWithPath: CommandLine.arguments[1])
        let space = CGColorSpaceCreateDeviceRGB()
        let context = CGContext(data: nil, width: 4, height: 4, bitsPerComponent: 8, bytesPerRow: 16,
                                space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
        let image = context.makeImage()!
        let input = (image.width, image.height, image.bytesPerRow)
        let bytes = image.bytesPerRow * image.height

        for (name, budget, limit) in [("count", 100 * bytes, 32), ("bytes", 2 * bytes, 2)] {
            let queue = DispatchQueue(label: name)
            let writer = FrameWriter(queue: queue, byteLimit: budget)
            queue.suspend()
            var copies = 0
            for index in 0...limit {
                let file = directory.appendingPathComponent("\(name)-\(index).png")
                let accepted = writer.write(input: input, to: file, format: .png, width: image.width, height: image.height) {
                    copies += 1
                    return image
                }
                precondition(accepted == (index < limit), "unexpected admission for \(name) #\(index)")
            }
            precondition(copies == limit, "the refused image was copied")
            queue.resume()
            let errors = await writer.finish()
            precondition(errors.count == 1 && errors[0].contains("\(name)-\(limit).png"))
            for index in 0...limit {
                let file = directory.appendingPathComponent("\(name)-\(index).png")
                precondition(FileManager.default.fileExists(atPath: file.path) == (index < limit))
            }
        }

        let writer = FrameWriter(byteLimit: bytes)
        for index in 0..<2 {
            let file = directory.appendingPathComponent("drained-\(index).png")
            precondition(writer.write(input: input, to: file, format: .png, width: image.width, height: image.height) { image })
            let errors = await writer.finish()
            precondition(errors.isEmpty, "a drained writer did not release its reservation")
        }
        let scaled = directory.appendingPathComponent("scaled.png")
        precondition(!writer.write(input: input, to: scaled, format: .png, width: 8, height: 8) {
            preconditionFailure("the resampled raster would not fit")
        })
        let badFile = directory.appendingPathComponent("missing/failed.png")
        let failingWriter = FrameWriter()
        precondition(failingWriter.write(input: input, to: badFile, format: .png, width: image.width, height: image.height) { image })
        let failures = await failingWriter.finish()
        precondition(failures.count == 1 && failures[0].contains(badFile.path), "the encode error was lost")
    }
}
