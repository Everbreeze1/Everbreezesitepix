import AVFoundation
import CoreImage
import ImageIO
import UIKit

/// The front and back cameras and the microphone, running together.
///
/// Two queues: `control` sets the cameras up and starts and stops them, which
/// can block, and `frames` receives every picture and sound and owns the
/// recording. The callbacks to the view are made on the main thread.
final class DualCamera: NSObject {
  struct Still {
    let url: URL
    let width: Int
    let height: Int
    let exif: [String: Any]
  }

  private struct Take {
    let maxSeconds: Double?
    let done: (Result<URL, Error>) -> Void
    var recorder: DualRecorder?
  }

  /// How long both cameras get to show a first picture.
  private static let startTimeout: TimeInterval = 4
  /// 16x at a full pinch, so spreading the fingers twice as far zooms 2x.
  private static let maxZoom: CGFloat = 16
  private static let framesPerSecond: Int32 = 30
  /// 12 megapixels. More takes too long to save in the middle of a recording.
  private static let maxStillPixels = 13_000_000

  var onReady: (() -> Void)?
  var onFailure: ((String) -> Void)?

  let backPreview: AVCaptureVideoPreviewLayer
  let frontPreview: AVCaptureVideoPreviewLayer

  private let session = AVCaptureMultiCamSession()
  private let control = DispatchQueue(label: "co.everlumen.dual.control")
  private let frames = DispatchQueue(label: "co.everlumen.dual.frames", qos: .userInitiated)
  private let context = CIContext(options: [.cacheIntermediates: false])

  private let backOutput = AVCaptureVideoDataOutput()
  private let frontOutput = AVCaptureVideoDataOutput()
  private let soundOutput = AVCaptureAudioDataOutput()
  private let photoOutput = AVCapturePhotoOutput()

  // On `control`.
  private var configured = false
  private var wanted = false
  private var retried = false
  private var backDevice: AVCaptureDevice?
  private var frontDevice: AVCaptureDevice?
  private var hasSound = false
  private var zoom: CGFloat = 0
  private var orientation: AVCaptureVideoOrientation = .portrait
  private var recordingLocked = false
  private var stills: [Int64: StillReceiver] = [:]
  private var pressure: [NSKeyValueObservation] = []

  // On `frames`.
  private var ready = false
  private var run = 0
  private var latestFront: CVPixelBuffer?
  private var take: Take?

  override init() {
    backPreview = AVCaptureVideoPreviewLayer(sessionWithNoConnection: session)
    frontPreview = AVCaptureVideoPreviewLayer(sessionWithNoConnection: session)
    super.init()
    let centre = NotificationCenter.default
    centre.addObserver(
      self, selector: #selector(interrupted), name: .AVCaptureSessionWasInterrupted,
      object: session)
    centre.addObserver(
      self, selector: #selector(runtimeError), name: .AVCaptureSessionRuntimeError,
      object: session)
  }

  // MARK: - Starting and stopping

  func start(_ orientation: AVCaptureVideoOrientation) {
    control.async {
      self.wanted = true
      self.orientation = orientation
      if !self.configured {
        do {
          try self.configure()
          self.configured = true
        } catch {
          self.fail(error.localizedDescription)
          return
        }
      }
      self.applyOrientation(all: true)
      self.frames.async {
        self.ready = false
        self.latestFront = nil
        self.run += 1
        let run = self.run
        self.frames.asyncAfter(deadline: .now() + Self.startTimeout) {
          guard self.run == run, !self.ready else { return }
          self.fail("The two cameras did not start together")
        }
      }
      self.session.startRunning()
    }
  }

  func stop() {
    stopRecording()
    control.async {
      self.wanted = false
      self.session.stopRunning()
      self.frames.async {
        self.run += 1
        self.latestFront = nil
      }
    }
  }

  private func fail(_ message: String) {
    DispatchQueue.main.async { self.onFailure?(message) }
  }

  /// A phone call, or another app taking the camera: no more pictures are
  /// coming, so what was recorded is kept.
  @objc private func interrupted() {
    stopRecording()
  }

  @objc private func runtimeError(_ note: Notification) {
    let error = note.userInfo?[AVCaptureSessionErrorKey] as? Error
    stopRecording()
    control.async {
      guard self.wanted else { return }
      guard !self.retried else {
        self.fail(error?.localizedDescription ?? "The two cameras stopped")
        return
      }
      self.retried = true
      self.session.startRunning()
    }
  }

  // MARK: - Setting up

  private func configure() throws {
    guard AVCaptureMultiCamSession.isMultiCamSupported,
      let back = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back),
      let front = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .front)
    else { throw DualCameraError("This phone cannot use both cameras at once") }

    try connectEverything(back, front)

    // Known once the setup is committed. Over 1 is more than the phone can run:
    // settle for a smaller back picture.
    if session.hardwareCost > 1, let smallest = Self.backFormats(back).min(by: Self.isSmaller) {
      session.beginConfiguration()
      defer { session.commitConfiguration() }
      try use(smallest, on: back)
    }
    guard session.hardwareCost <= 1 else {
      throw DualCameraError("This phone cannot run both cameras together")
    }
    if let size = Self.stillSize(back.activeFormat) { photoOutput.maxPhotoDimensions = size }

    backDevice = back
    frontDevice = front
    pressure = [back, front].map { device in
      device.observe(\.systemPressureState, options: [.new]) { [weak self] device, _ in
        let level = device.systemPressureState.level
        self?.control.async { self?.slowDown(for: level) }
      }
    }
  }

  private func connectEverything(_ back: AVCaptureDevice, _ front: AVCaptureDevice) throws {
    session.beginConfiguration()
    defer { session.commitConfiguration() }

    let backPort = try addCamera(back)
    let frontPort = try addCamera(front)

    try use(Self.backFormats(back).first, on: back)
    try use(Self.frontFormat(front), on: front)

    let pictures = [
      kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
    ]
    for output in [backOutput, frontOutput] {
      output.videoSettings = pictures
      output.alwaysDiscardsLateVideoFrames = true
      output.setSampleBufferDelegate(self, queue: frames)
    }
    try connect(backPort, to: backOutput)
    try connect(frontPort, to: frontOutput)
    try connect(backPort, to: photoOutput)
    try connect(backPort, to: backPreview)
    try connect(frontPort, to: frontPreview)

    // The person sees themselves as in a mirror. The recording is the right way
    // round, so writing they hold up can be read.
    mirror(frontPreview.connection, true)
    mirror(frontOutput.connection(with: .video), false)

    soundOutput.setSampleBufferDelegate(self, queue: frames)
    if AVCaptureDevice.authorizationStatus(for: .audio) == .authorized { try addSound() }
  }

  private func addCamera(_ device: AVCaptureDevice) throws -> AVCaptureInput.Port {
    let input = try AVCaptureDeviceInput(device: device)
    guard session.canAddInput(input) else {
      throw DualCameraError("A camera is not available")
    }
    session.addInputWithNoConnections(input)
    guard
      let port = input.ports(
        for: .video, sourceDeviceType: device.deviceType, sourceDevicePosition: device.position
      ).first
    else { throw DualCameraError("A camera is not available") }
    return port
  }

  private func connect(_ port: AVCaptureInput.Port, to output: AVCaptureOutput) throws {
    guard session.canAddOutput(output) else {
      throw DualCameraError("The cameras could not be connected")
    }
    session.addOutputWithNoConnections(output)
    try add(AVCaptureConnection(inputPorts: [port], output: output))
  }

  private func connect(_ port: AVCaptureInput.Port, to preview: AVCaptureVideoPreviewLayer) throws {
    try add(AVCaptureConnection(inputPort: port, videoPreviewLayer: preview))
  }

  private func add(_ connection: AVCaptureConnection) throws {
    guard session.canAddConnection(connection) else {
      throw DualCameraError("The cameras could not be connected")
    }
    session.addConnection(connection)
  }

  private func mirror(_ connection: AVCaptureConnection?, _ mirrored: Bool) {
    guard let connection, connection.isVideoMirroringSupported else { return }
    connection.automaticallyAdjustsVideoMirroring = false
    connection.isVideoMirrored = mirrored
  }

  /// The microphone, once it is allowed. Asked for at Record, so it can come
  /// after the cameras are already running.
  private func addSound() throws {
    guard !hasSound else { return }
    guard let microphone = AVCaptureDevice.default(for: .audio) else {
      throw DualCameraError("The microphone is not available")
    }
    let input = try AVCaptureDeviceInput(device: microphone)
    guard session.canAddInput(input) else {
      throw DualCameraError("The microphone is not available")
    }
    session.addInputWithNoConnections(input)
    guard
      let port = input.ports(
        for: .audio, sourceDeviceType: microphone.deviceType, sourceDevicePosition: .unspecified
      ).first
    else {
      session.removeInput(input)
      throw DualCameraError("The microphone is not available")
    }
    try connect(port, to: soundOutput)
    hasSound = true
  }

  private func use(_ format: AVCaptureDevice.Format?, on device: AVCaptureDevice) throws {
    guard let format else { throw DualCameraError("This phone cannot run both cameras together") }
    try device.lockForConfiguration()
    defer { device.unlockForConfiguration() }
    device.activeFormat = format
    let each = CMTime(value: 1, timescale: Self.framesPerSecond)
    device.activeVideoMinFrameDuration = each
    device.activeVideoMaxFrameDuration = each
  }

  /// A long walk heats the phone. Fewer pictures a second keeps it recording.
  private func slowDown(for level: AVCaptureDevice.SystemPressureState.Level) {
    let rate: Int32
    switch level {
    case .serious: rate = 20
    case .critical, .shutdown: rate = 15
    default: rate = Self.framesPerSecond
    }
    for device in [backDevice, frontDevice].compactMap({ $0 }) {
      guard (try? device.lockForConfiguration()) != nil else { continue }
      device.activeVideoMinFrameDuration = CMTime(value: 1, timescale: rate)
      device.activeVideoMaxFrameDuration = CMTime(value: 1, timescale: rate)
      device.unlockForConfiguration()
    }
  }

  // MARK: - Choosing formats

  private static func usable(_ device: AVCaptureDevice) -> [AVCaptureDevice.Format] {
    device.formats.filter { format in
      let kind = CMFormatDescriptionGetMediaSubType(format.formatDescription)
      return format.isMultiCamSupported
        && (kind == kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
          || kind == kCVPixelFormatType_420YpCbCr8BiPlanarFullRange)
        && format.videoSupportedFrameRateRanges.contains {
          $0.minFrameRate <= 15 && $0.maxFrameRate >= Double(framesPerSecond)
        }
    }
  }

  private static func size(_ format: AVCaptureDevice.Format) -> CMVideoDimensions {
    CMVideoFormatDescriptionGetDimensions(format.formatDescription)
  }

  private static func pixels(_ size: CMVideoDimensions) -> Int { Int(size.width) * Int(size.height) }

  private static func isSmaller(_ a: AVCaptureDevice.Format, _ b: AVCaptureDevice.Format) -> Bool {
    pixels(size(a)) < pixels(size(b))
  }

  private static func stillSize(_ format: AVCaptureDevice.Format) -> CMVideoDimensions? {
    format.supportedMaxPhotoDimensions
      .filter { pixels($0) <= maxStillPixels }
      .max { pixels($0) < pixels($1) }
  }

  /// Widescreen, 720p or 1080p, the ones with the sharpest snaps first and then
  /// the smallest, which is the least work for the phone.
  private static func backFormats(_ device: AVCaptureDevice) -> [AVCaptureDevice.Format] {
    usable(device)
      .filter {
        let size = size($0)
        return (720...1080).contains(size.height) && size.width * 9 == size.height * 16
      }
      .sorted { a, b in
        let stillA = stillSize(a).map(pixels) ?? 0
        let stillB = stillSize(b).map(pixels) ?? 0
        return stillA == stillB ? isSmaller(a, b) : stillA > stillB
      }
  }

  /// The smallest that is still sharp in a small window.
  private static func frontFormat(_ device: AVCaptureDevice) -> AVCaptureDevice.Format? {
    usable(device).filter { size($0).height >= 480 }.min(by: isSmaller)
  }

  // MARK: - Zoom and turning

  func setZoom(_ value: Double) {
    control.async {
      self.zoom = min(1, max(0, value))
      self.applyZoom()
    }
  }

  private func applyZoom() {
    guard let device = backDevice, (try? device.lockForConfiguration()) != nil else { return }
    let most = min(Self.maxZoom, device.activeFormat.videoMaxZoomFactor)
    device.videoZoomFactor = pow(most, zoom)
    device.unlockForConfiguration()
  }

  func setOrientation(_ value: AVCaptureVideoOrientation) {
    control.async {
      guard value != self.orientation else { return }
      self.orientation = value
      self.applyOrientation(all: !self.recordingLocked)
    }
  }

  /// The live picture always follows the phone. A recording keeps the way up it
  /// started with, since a video cannot change shape part way.
  private func applyOrientation(all: Bool) {
    var connections = [backPreview.connection, frontPreview.connection]
    if all {
      connections += [backOutput.connection(with: .video), frontOutput.connection(with: .video)]
    }
    for connection in connections.compactMap({ $0 }) where connection.isVideoOrientationSupported {
      connection.videoOrientation = orientation
    }
  }

  // MARK: - Recording

  func record(maxSeconds: Double?, _ done: @escaping (Result<URL, Error>) -> Void) {
    control.async {
      do {
        guard self.configured, self.session.isRunning else {
          throw DualCameraError("The cameras are still starting")
        }
        guard !self.recordingLocked else { throw DualCameraError("Already recording") }
        // A walk with no narration is no use, so no sound is a failure.
        if !self.hasSound {
          self.session.beginConfiguration()
          defer { self.session.commitConfiguration() }
          try self.addSound()
        }
      } catch {
        done(.failure(error))
        return
      }
      self.recordingLocked = true
      self.frames.async { self.take = Take(maxSeconds: maxSeconds, done: done) }
    }
  }

  func stopRecording() {
    // Through `control` too, so a Stop straight after Record cannot overtake it.
    control.async { self.frames.async { self.finishTake() } }
  }

  /// On `frames`.
  private func finishTake() {
    guard let ended = take else { return }
    take = nil
    control.async {
      self.recordingLocked = false
      self.applyOrientation(all: true)
    }
    guard let recorder = ended.recorder else {
      ended.done(.failure(DualCameraError("Nothing was recorded")))
      return
    }
    // The app may be on its way to the background: ask for time to close the file.
    let background = UIApplication.shared.beginBackgroundTask(withName: "Save walkthrough")
    recorder.finish { result in
      ended.done(result)
      UIApplication.shared.endBackgroundTask(background)
    }
  }

  /// On `frames`.
  private func record(_ back: CVPixelBuffer, at time: CMTime) {
    guard var current = take else { return }
    if current.recorder == nil {
      do {
        current.recorder = try DualRecorder(firstFrame: back, at: time, context: context)
        take = current
      } catch {
        take = nil
        control.async { self.recordingLocked = false }
        current.done(.failure(error))
        return
      }
    }
    guard let recorder = current.recorder else { return }
    recorder.appendVideo(back: back, front: latestFront, at: time)
    let seconds = CMTimeGetSeconds(CMTimeSubtract(time, recorder.startTime))
    if recorder.hasFailed || seconds >= current.maxSeconds ?? .infinity { finishTake() }
  }

  // MARK: - Snaps

  /// A full photo from the back camera alone, without the small window: a snap
  /// is a picture of the job.
  func takePicture(
    _ orientation: AVCaptureVideoOrientation, _ done: @escaping (Result<Still, Error>) -> Void
  ) {
    control.async {
      guard self.session.isRunning, let connection = self.photoOutput.connection(with: .video)
      else {
        done(.failure(DualCameraError("The cameras are still starting")))
        return
      }
      if connection.isVideoOrientationSupported { connection.videoOrientation = orientation }

      let settings = AVCapturePhotoSettings(format: [AVVideoCodecKey: AVVideoCodecType.jpeg])
      settings.maxPhotoDimensions = self.photoOutput.maxPhotoDimensions
      settings.photoQualityPrioritization = .speed
      if #available(iOS 18.0, *), self.photoOutput.isShutterSoundSuppressionSupported {
        // The click would be in the narration.
        settings.isShutterSoundSuppressionEnabled = true
      }
      let id = settings.uniqueID
      let receiver = StillReceiver(context: self.context) { result in
        done(result)
        self.control.async { self.stills[id] = nil }
      }
      self.stills[id] = receiver
      self.photoOutput.capturePhoto(with: settings, delegate: receiver)
    }
  }
}

extension DualCamera: AVCaptureVideoDataOutputSampleBufferDelegate,
  AVCaptureAudioDataOutputSampleBufferDelegate
{
  func captureOutput(
    _ output: AVCaptureOutput, didOutput sample: CMSampleBuffer, from connection: AVCaptureConnection
  ) {
    if output === soundOutput {
      take?.recorder?.appendAudio(sample)
      return
    }
    guard let picture = CMSampleBufferGetImageBuffer(sample) else { return }
    if output === frontOutput {
      latestFront = picture
      return
    }
    if !ready, latestFront != nil {
      ready = true
      control.async { self.applyZoom() }
      DispatchQueue.main.async { self.onReady?() }
    }
    record(picture, at: CMSampleBufferGetPresentationTimeStamp(sample))
  }
}

/// Waits for one snap, turns it upright and saves it.
private final class StillReceiver: NSObject, AVCapturePhotoCaptureDelegate {
  private let context: CIContext
  private let done: (Result<DualCamera.Still, Error>) -> Void

  init(context: CIContext, done: @escaping (Result<DualCamera.Still, Error>) -> Void) {
    self.context = context
    self.done = done
  }

  func photoOutput(
    _ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?
  ) {
    if let error {
      done(.failure(error))
      return
    }
    guard let data = photo.fileDataRepresentation() else {
      done(.failure(DualCameraError("The photo could not be made")))
      return
    }
    let exif = photo.metadata[kCGImagePropertyExifDictionary as String] as? [String: Any] ?? [:]
    let context = self.context
    let done = self.done
    DispatchQueue.global(qos: .userInitiated).async {
      done(Result { try Self.save(data, exif: exif, context: context) })
    }
  }

  private static func save(_ data: Data, exif: [String: Any], context: CIContext) throws
    -> DualCamera.Still
  {
    let quality = CIImageRepresentationOption(
      rawValue: kCGImageDestinationLossyCompressionQuality as String)
    guard let picture = CIImage(data: data, options: [.applyOrientationProperty: true]),
      let colours = CGColorSpace(name: CGColorSpace.sRGB),
      let jpeg = context.jpegRepresentation(
        of: picture, colorSpace: colours, options: [quality: 0.92])
    else { throw DualCameraError("The photo could not be made") }
    let url = FileManager.default.temporaryDirectory
      .appendingPathComponent("snap-\(UUID().uuidString).jpg")
    try jpeg.write(to: url)
    return DualCamera.Still(
      url: url,
      width: Int(picture.extent.width),
      height: Int(picture.extent.height),
      // Only what can cross to JavaScript.
      exif: exif.filter { $0.value is String || $0.value is NSNumber })
  }
}
