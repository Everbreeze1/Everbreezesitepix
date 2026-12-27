import ExpoModulesCore
import UIKit
import Vision
import VisionKit

/// Apple's own document scanner and text reader, for the camera's Scan mode.
///
/// `scanDocument` opens the scanner Notes and Files use: it finds the page by
/// itself, takes it when it is steady, flattens it, and takes as many pages as
/// are shown to it. `recognizeText` reads the words on a page. Both run on the
/// phone and need no connection.
public class EverlumenScanModule: Module {
  /// Held while the scanner is up: its delegate is a weak reference.
  private var scan: DocumentScan?

  public func definition() -> ModuleDefinition {
    Name("EverlumenScan")

    AsyncFunction("scanDocument") { (promise: Promise) in
      DispatchQueue.main.async {
        guard VNDocumentCameraViewController.isSupported else {
          promise.resolve(["status": "unsupported", "pages": []])
          return
        }
        guard self.scan == nil else {
          promise.reject("ERR_SCAN_BUSY", "The scanner is already open")
          return
        }
        guard let presenter = self.appContext?.utilities?.currentViewController() else {
          promise.reject("ERR_SCAN_FAILED", "There is no screen to open the scanner over")
          return
        }
        let scan = DocumentScan { [weak self] outcome in
          self?.scan = nil
          switch outcome {
          case .pages(let pages):
            promise.resolve(["status": "scanned", "pages": pages])
          case .cancelled:
            promise.resolve(["status": "cancelled", "pages": []])
          case .failed(let message):
            promise.reject("ERR_SCAN_FAILED", message)
          }
        }
        self.scan = scan
        let camera = VNDocumentCameraViewController()
        camera.delegate = scan
        camera.modalPresentationStyle = .fullScreen
        presenter.present(camera, animated: true)
      }
    }

    AsyncFunction("recognizeText") { (uri: URL, promise: Promise) in
      DispatchQueue.global(qos: .userInitiated).async {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.usesLanguageCorrection = true
        if #available(iOS 16.0, *) {
          request.automaticallyDetectsLanguage = true
        }
        do {
          try VNImageRequestHandler(url: uri, options: [:]).perform([request])
          let lines = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }
          promise.resolve(lines.joined(separator: "\n"))
        } catch {
          promise.reject("ERR_TEXT_FAILED", error.localizedDescription)
        }
      }
    }
  }
}

private enum ScanOutcome {
  case pages([[String: Any]])
  case cancelled
  case failed(String)
}

/// One trip through the scanner. Reports back once it has closed, so whatever
/// opens next is not presented over a screen that is still going away.
private final class DocumentScan: NSObject, VNDocumentCameraViewControllerDelegate {
  private let done: (ScanOutcome) -> Void

  init(done: @escaping (ScanOutcome) -> Void) {
    self.done = done
  }

  func documentCameraViewController(
    _ controller: VNDocumentCameraViewController,
    didFinishWith scan: VNDocumentCameraScan
  ) {
    let done = self.done
    controller.dismiss(animated: true) {
      // Encoding a page takes a moment; off the main thread so the camera
      // underneath comes straight back.
      DispatchQueue.global(qos: .userInitiated).async {
        let outcome: ScanOutcome
        do {
          outcome = .pages(try DocumentScan.write(scan))
        } catch {
          outcome = .failed(error.localizedDescription)
        }
        DispatchQueue.main.async { done(outcome) }
      }
    }
  }

  func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController) {
    let done = self.done
    controller.dismiss(animated: true) { done(.cancelled) }
  }

  func documentCameraViewController(
    _ controller: VNDocumentCameraViewController,
    didFailWithError error: Error
  ) {
    let done = self.done
    controller.dismiss(animated: true) { done(.failed(error.localizedDescription)) }
  }

  /// Each page as a JPEG in the cache folder, where camera shots also start.
  private static func write(_ scan: VNDocumentCameraScan) throws -> [[String: Any]] {
    let folder = FileManager.default.temporaryDirectory
      .appendingPathComponent("everlumen-scans", isDirectory: true)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)

    var pages: [[String: Any]] = []
    for index in 0..<scan.pageCount {
      try autoreleasepool {
        let image = scan.imageOfPage(at: index)
        guard let data = image.jpegData(compressionQuality: 0.92) else {
          throw CocoaError(.fileWriteUnknown)
        }
        let file = folder.appendingPathComponent("\(UUID().uuidString).jpg")
        try data.write(to: file)
        pages.append([
          "uri": file.absoluteString,
          "width": Int(image.size.width * image.scale),
          "height": Int(image.size.height * image.scale),
        ])
      }
    }
    return pages
  }
}
