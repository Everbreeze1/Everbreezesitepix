import AVFoundation
import ExpoModulesCore
import UIKit

/// The back camera, filling the view, with the front camera in a small window.
///
/// Only the live picture is here. The cameras themselves are `DualCamera`,
/// which works off the main thread.
public final class EverlumenDualCameraView: ExpoView {
  let onCameraReady = EventDispatcher()
  let onMountError = EventDispatcher()

  let camera = DualCamera()

  /// Where the small window's top left corner goes, clear of the buttons.
  var insetOrigin: CGPoint = .zero {
    didSet { setNeedsLayout() }
  }

  public required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    backgroundColor = .black

    camera.backPreview.videoGravity = .resizeAspectFill
    layer.addSublayer(camera.backPreview)

    let front = camera.frontPreview
    front.videoGravity = .resizeAspectFill
    front.backgroundColor = UIColor.black.cgColor
    front.borderColor = UIColor.white.cgColor
    front.borderWidth = 2
    front.masksToBounds = true
    layer.addSublayer(front)

    camera.onReady = { [weak self] in self?.onCameraReady([:]) }
    camera.onFailure = { [weak self] message in self?.onMountError(["message": message]) }
  }

  public override func layoutSubviews() {
    super.layoutSubviews()
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    camera.backPreview.frame = bounds
    let size = InsetShape.size(in: bounds.size)
    camera.frontPreview.frame = CGRect(origin: insetOrigin, size: size)
    camera.frontPreview.cornerRadius = InsetShape.radius(for: size)
    CATransaction.commit()
    camera.setOrientation(orientation)
  }

  public override func didMoveToWindow() {
    super.didMoveToWindow()
    if window != nil {
      camera.start(orientation)
    } else {
      camera.stop()
    }
  }

  func record(maxSeconds: Double?, _ promise: Promise) {
    camera.setOrientation(orientation)
    camera.record(maxSeconds: maxSeconds) { result in
      switch result {
      case .success(let url): promise.resolve(["uri": url.absoluteString])
      case .failure(let error): promise.reject("ERR_DUAL_RECORD", error.localizedDescription)
      }
    }
  }

  func takePicture(_ promise: Promise) {
    camera.takePicture(orientation) { result in
      switch result {
      case .success(let still):
        promise.resolve([
          "uri": still.url.absoluteString,
          "width": still.width,
          "height": still.height,
          "exif": still.exif,
        ])
      case .failure(let error): promise.reject("ERR_DUAL_PHOTO", error.localizedDescription)
      }
    }
  }

  private var orientation: AVCaptureVideoOrientation {
    switch window?.windowScene?.interfaceOrientation {
    case .landscapeLeft: return .landscapeLeft
    case .landscapeRight: return .landscapeRight
    case .portraitUpsideDown: return .portraitUpsideDown
    default: return .portrait
    }
  }
}
