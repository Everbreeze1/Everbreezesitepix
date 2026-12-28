import ExpoModulesCore
import UIKit

/// Asks iOS for time to finish uploads when the app leaves the screen.
///
/// The system grants about thirty seconds and takes it back when it chooses, so
/// the expiration handler must end the task: iOS kills an app that does not.
public class EverlumenBackgroundTimeModule: Module {
  /// Only touched on the main queue.
  private var task: UIBackgroundTaskIdentifier = .invalid

  public func definition() -> ModuleDefinition {
    Name("EverlumenBackgroundTime")

    Function("begin") {
      DispatchQueue.main.async { self.begin() }
    }

    Function("end") {
      DispatchQueue.main.async { self.end() }
    }

    OnDestroy {
      DispatchQueue.main.async { self.end() }
    }
  }

  private func begin() {
    guard task == .invalid else { return }
    task = UIApplication.shared.beginBackgroundTask(withName: "Send photos") { [weak self] in
      self?.end()
    }
  }

  private func end() {
    guard task != .invalid else { return }
    UIApplication.shared.endBackgroundTask(task)
    task = .invalid
  }
}
