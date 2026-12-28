import AVFoundation
import ExpoModulesCore

struct DualRecordOptions: Record {
  @Field var maxDuration: Double?
}

/// Both cameras at once, for a walkthrough that shows who is talking.
///
/// The view's functions carry expo-camera's names, so the walkthrough recorder
/// drives either camera with the same code.
public class EverlumenDualCameraModule: Module {
  public func definition() -> ModuleDefinition {
    Name("EverlumenDualCamera")

    Function("isSupported") { () -> Bool in
      AVCaptureMultiCamSession.isMultiCamSupported
    }

    View(EverlumenDualCameraView.self) {
      Events("onCameraReady", "onMountError")

      Prop("zoom") { (view: EverlumenDualCameraView, zoom: Double) in
        view.camera.setZoom(zoom)
      }
      Prop("insetTop") { (view: EverlumenDualCameraView, top: Double) in
        view.insetOrigin.y = top
      }
      Prop("insetLeft") { (view: EverlumenDualCameraView, left: Double) in
        view.insetOrigin.x = left
      }

      AsyncFunction("recordAsync") {
        (view: EverlumenDualCameraView, options: DualRecordOptions?, promise: Promise) in
        view.record(maxSeconds: options?.maxDuration, promise)
      }.runOnQueue(.main)

      AsyncFunction("stopRecording") { (view: EverlumenDualCameraView) in
        view.camera.stopRecording()
      }.runOnQueue(.main)

      // Takes expo-camera's options so the call is the same; none of them apply.
      AsyncFunction("takePictureAsync") {
        (view: EverlumenDualCameraView, _: [String: Any]?, promise: Promise) in
        view.takePicture(promise)
      }.runOnQueue(.main)
    }
  }
}
