import AVFoundation
import ExpoModulesCore
import Speech

final class LiveWordsUnavailableException: Exception {
  override var reason: String { "Live words are not available right now" }
}

/// Listens to the microphone and reports the words so far.
///
/// It leaves the audio session alone: the voice note recorder has already set
/// it up and is recording from the same microphone. Everything runs on the
/// main queue except the microphone tap.
final class LiveWordsListener {
  private let engine = AVAudioEngine()
  private var recognizer: SFSpeechRecognizer?
  private var task: SFSpeechRecognitionTask?
  private var onWords: ((String, Int) -> Void)?
  /// Counts recognition tasks, so a new one's words are not taken for a
  /// correction of the last one's.
  private var part = 0
  private var partStarted = Date.distantPast

  private let lock = NSLock()
  /// Read by the microphone tap, on its own thread.
  private var request: SFSpeechAudioBufferRecognitionRequest?

  /// A recognizer that works on the phone itself, in the phone's language.
  static func makeRecognizer() -> SFSpeechRecognizer? {
    if let own = SFSpeechRecognizer(), own.supportsOnDeviceRecognition { return own }
    // English outside the US does not always have its own on-device model.
    guard Locale.current.language.languageCode?.identifier == "en",
      let english = SFSpeechRecognizer(locale: Locale(identifier: "en-US")),
      english.supportsOnDeviceRecognition
    else { return nil }
    return english
  }

  func start(onWords: @escaping (String, Int) -> Void) throws {
    stop()
    guard SFSpeechRecognizer.authorizationStatus() == .authorized,
      let recognizer = Self.makeRecognizer()
    else { throw LiveWordsUnavailableException() }

    let input = engine.inputNode
    let format = input.outputFormat(forBus: 0)
    // Installing a tap with an empty format crashes.
    guard format.sampleRate > 0, format.channelCount > 0 else {
      throw LiveWordsUnavailableException()
    }

    self.recognizer = recognizer
    self.onWords = onWords
    listen()
    input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
      self?.currentRequest?.append(buffer)
    }
    do {
      engine.prepare()
      try engine.start()
    } catch {
      stop()
      throw error
    }
  }

  func stop() {
    guard recognizer != nil else { return }
    engine.inputNode.removeTap(onBus: 0)
    engine.stop()
    // Cleared first, so the cancelled task does not start another.
    recognizer = nil
    onWords = nil
    currentRequest?.endAudio()
    currentRequest = nil
    task?.cancel()
    task = nil
  }

  private var currentRequest: SFSpeechAudioBufferRecognitionRequest? {
    get {
      lock.lock()
      defer { lock.unlock() }
      return request
    }
    set {
      lock.lock()
      defer { lock.unlock() }
      request = newValue
    }
  }

  private func listen() {
    guard let recognizer else { return }
    let request = SFSpeechAudioBufferRecognitionRequest()
    request.shouldReportPartialResults = true
    request.requiresOnDeviceRecognition = true
    request.addsPunctuation = true
    request.taskHint = .dictation

    part += 1
    let thisPart = part
    partStarted = Date()
    currentRequest = request
    task = recognizer.recognitionTask(with: request) { [weak self] result, error in
      guard let self, self.recognizer != nil, thisPart == self.part else { return }
      if let text = result?.bestTranscription.formattedString, !text.isEmpty {
        self.onWords?(text, thisPart)
      }
      if error != nil || result?.isFinal == true { self.listenAgain() }
    }
  }

  /// A long pause ends a recognition task while the note is still recording.
  /// One that ended at once would only do so again, so then it gives up.
  private func listenAgain() {
    currentRequest = nil
    task = nil
    if Date().timeIntervalSince(partStarted) > 1 { listen() }
  }
}
