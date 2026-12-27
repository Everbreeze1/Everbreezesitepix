import ARKit
import ExpoModulesCore

/// Live measuring for the camera's Measure mode, on an iPhone with LiDAR.
public class EverlumenMeasureModule: Module {
  public func definition() -> ModuleDefinition {
    Name("EverlumenMeasure")

    Function("isSupported") { () -> Bool in
      ARWorldTrackingConfiguration.supportsFrameSemantics(.sceneDepth)
    }

    View(EverlumenMeasureView.self) {
      Events("onMeasureState")

      Prop("active") { (view: EverlumenMeasureView, active: Bool) in
        view.setActive(active)
      }

      AsyncFunction("addPoint") { (view: EverlumenMeasureView) in
        view.addPointAtCentre()
      }.runOnQueue(.main)

      AsyncFunction("undo") { (view: EverlumenMeasureView) in
        view.undo()
      }.runOnQueue(.main)

      AsyncFunction("capture") { (view: EverlumenMeasureView, promise: Promise) in
        view.capture(promise)
      }.runOnQueue(.main)
    }
  }
}
