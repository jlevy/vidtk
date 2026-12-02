// The host's two outputs: one JSON object a line on stdout (a reply or an event), and a
// message on stderr before it exits on a failure it cannot answer as a reply.
import Foundation

/// A command's failure, answered as `{"id", "ok": false, "error": description}`.
struct Failure: Error, CustomStringConvertible {
    let description: String
}

/// Writes `object` as one line on stdout. Called only on the main actor, so lines never
/// interleave.
@MainActor
func emit(_ object: [String: Any]) {
    // JSONSerialization raises an Objective-C exception, which Swift cannot catch, on a
    // value it cannot encode (NaN, or a type it does not know), so that is checked first.
    guard JSONSerialization.isValidJSONObject(object),
          let data = try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys])
    else {
        fail("could not encode a reply as JSON: \(object)")
    }
    FileHandle.standardOutput.write(data + Data("\n".utf8))
}

/// Ends the host with `message` on stderr. The client reports it with the exit status.
func fail(_ message: String) -> Never {
    FileHandle.standardError.write(Data("vidtk-macos-host: \(message)\n".utf8))
    exit(1)
}

/// Milliseconds since the Unix epoch on the wall clock, the page's `Date.now()` clock.
func wallMs() -> Double { Date().timeIntervalSince1970 * 1000 }

/// The `id` of a command line that is not a JSON object: the number after its first
/// `"id":`, or nil when it has none. The client fails that command at once with the reply,
/// rather than waiting out its bound.
func unreadableLineId(_ line: String) -> Int? {
    guard let pattern = try? NSRegularExpression(pattern: #""id"\s*:\s*(\d+)"#),
          let match = pattern.firstMatch(in: line, range: NSRange(line.startIndex..., in: line)),
          let range = Range(match.range(at: 1), in: line)
    else { return nil }
    return Int(line[range])
}

/// A number a command carries, whether JSON gave it as an integer or a double, or
/// `fallback` when it has none.
func number(_ message: [String: Any], _ key: String, default fallback: Double = 0) -> Double {
    (message[key] as? NSNumber)?.doubleValue ?? fallback
}
