import ExpoModulesCore
import Speech

/// The words of a voice note, while it is being spoken.
///
/// Only a preview: the note is still recorded by expo-audio and transcribed by
/// the server. Speech is recognized on the phone and never sent to Apple.
public class EverlumenLiveWordsModule: Module {
  private let listener = LiveWordsListener()

  public func definition() -> ModuleDefinition {
    Name("EverlumenLiveWords")

    Events("onWords")

    Function("isSupported") { () -> Bool in
      LiveWordsListener.makeRecognizer() != nil
    }

    AsyncFunction("requestPermission") { (promise: Promise) in
      SFSpeechRecognizer.requestAuthorization { status in
        promise.resolve(status == .authorized)
      }
    }

    AsyncFunction("start") {
      try self.listener.start { [weak self] text, part in
        self?.sendEvent("onWords", ["text": text, "part": part])
      }
    }.runOnQueue(.main)

    AsyncFunction("stop") {
      self.listener.stop()
    }.runOnQueue(.main)

    OnDestroy {
      let listener = self.listener
      DispatchQueue.main.async { listener.stop() }
    }
  }
}
