// Load a page in this Mac's WebKit, the engine Safari uses, run a report script in it,
// then sample the screen at each image the report names, and print both as JSON:
//
//   swift scripts/webkit-report.swift <url> <script-file> <samples> <every-ms>
//
// The script is an async function body, run with `callAsyncJavaScript`, whose result has
// `images`, each with an `id` and its centre `x` and `y` in CSS pixels. The output is
// `{"report": <the result>, "samples": {"<id>": ["r,g,b", ...]}}`, sRGB, one entry per
// sample. The web view sits in a borderless window far off screen, so WebKit lays out and
// paints the page and nothing appears on screen.
//
// Exit 0 with the JSON on stdout, 1 when the page, the script, or a snapshot fails, and 2
// for a usage error or on the 120 s bound. tests/embed-browser.test.ts runs it.

import AppKit
import WebKit

let arguments = CommandLine.arguments
guard arguments.count == 5, let url = URL(string: arguments[1]),
  let body = try? String(contentsOfFile: arguments[2], encoding: .utf8),
  let samples = Int(arguments[3]), let every = Int(arguments[4])
else {
  FileHandle.standardError.write(
    "usage: webkit-report.swift <url> <script-file> <samples> <every-ms>\n".data(using: .utf8)!)
  exit(2)
}

func fail(_ message: String, _ code: Int32 = 1) -> Never {
  FileHandle.standardError.write("webkit-report: \(message)\n".data(using: .utf8)!)
  exit(code)
}

/// The sRGB colour of the snapshot's first pixel, as "r,g,b".
func firstPixel(_ image: NSImage) -> String? {
  guard let cg = image.cgImage(forProposedRect: nil, context: nil, hints: nil),
    let color = NSBitmapImageRep(cgImage: cg).colorAt(x: 0, y: 0)?.usingColorSpace(.sRGB)
  else { return nil }
  let channel = { (value: CGFloat) in Int((value * 255).rounded()) }
  return "\(channel(color.redComponent)),\(channel(color.greenComponent)),\(channel(color.blueComponent))"
}

final class Reporter: NSObject, WKNavigationDelegate {
  let view: WKWebView
  let body: String
  let samples: Int
  let every: Int
  var report: [String: Any] = [:]
  var points: [(id: String, x: Double, y: Double)] = []
  var seen: [String: [String]] = [:]

  init(body: String, samples: Int, every: Int) {
    self.body = body
    self.samples = samples
    self.every = every
    view = WKWebView(
      frame: NSRect(x: 0, y: 0, width: 1000, height: 1400),
      configuration: WKWebViewConfiguration())
    super.init()
    view.navigationDelegate = self
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    webView.callAsyncJavaScript(body, arguments: [:], in: nil, in: .page) { result in
      switch result {
      case .success(let value):
        guard let report = value as? [String: Any], let images = report["images"] as? [[String: Any]]
        else { fail("the script returned no report with images") }
        self.report = report
        self.points = images.compactMap { image in
          guard let id = image["id"] as? String, let x = image["x"] as? Double,
            let y = image["y"] as? Double
          else { return nil }
          return (id, x, y)
        }
        self.sample(round: 0)
      case .failure(let error):
        fail("the script failed: \(error)")
      }
    }
  }

  /// Take one snapshot of each image's centre per round, `every` ms apart.
  func sample(round: Int) {
    if round == samples {
      let output: [String: Any] = ["report": report, "samples": seen]
      guard let data = try? JSONSerialization.data(withJSONObject: output, options: [.sortedKeys])
      else { fail("the report is not JSON") }
      FileHandle.standardOutput.write(data)
      FileHandle.standardOutput.write("\n".data(using: .utf8)!)
      exit(0)
    }
    snapshot(index: 0) {
      DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(self.every)) {
        self.sample(round: round + 1)
      }
    }
  }

  func snapshot(index: Int, then done: @escaping () -> Void) {
    if index == points.count {
      done()
      return
    }
    let point = points[index]
    let configuration = WKSnapshotConfiguration()
    configuration.rect = CGRect(x: point.x, y: point.y, width: 1, height: 1)
    view.takeSnapshot(with: configuration) { image, error in
      guard let image, let pixel = firstPixel(image) else {
        fail("no snapshot of \(point.id): \(String(describing: error))")
      }
      self.seen[point.id, default: []].append(pixel)
      self.snapshot(index: index + 1, then: done)
    }
  }

  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    fail("the page failed: \(error)")
  }

  func webView(
    _ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
    withError error: Error
  ) {
    fail("the page failed to load: \(error)")
  }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let reporter = Reporter(body: body, samples: samples, every: every)
let window = NSWindow(
  contentRect: NSRect(x: -20000, y: -20000, width: 1000, height: 1400),
  styleMask: [.borderless], backing: .buffered, defer: false)
window.contentView = reporter.view
window.orderFrontRegardless()
reporter.view.load(URLRequest(url: url))
DispatchQueue.main.asyncAfter(deadline: .now() + 120) { fail("no result in 120 s", 2) }
app.run()
