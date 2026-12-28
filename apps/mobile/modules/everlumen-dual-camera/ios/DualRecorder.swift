import AVFoundation
import CoreImage
import CoreImage.CIFilterBuiltins

/// The small window's shape, shared by the live view and the recording so the
/// saved video looks like what was on screen.
enum InsetShape {
  static func size(in frame: CGSize) -> CGSize {
    let short = min(frame.width, frame.height) * 0.28
    let long = short * 4 / 3
    return frame.width > frame.height
      ? CGSize(width: long, height: short) : CGSize(width: short, height: long)
  }

  static func radius(for size: CGSize) -> CGFloat { min(size.width, size.height) * 0.12 }
}

struct DualCameraError: LocalizedError {
  let errorDescription: String?
  init(_ message: String) { errorDescription = message }
}

/// Draws the front camera over the back one and writes the result to an MP4.
///
/// Not thread safe: everything here runs on the camera's frame queue.
final class DualRecorder {
  /// The same picture size and bitrate the one-camera walkthrough records at.
  private static let longSide: CGFloat = 1280
  private static let videoBitrate = 2_500_000

  private let writer: AVAssetWriter
  private let video: AVAssetWriterInput
  private let audio: AVAssetWriterInput
  private let adaptor: AVAssetWriterInputPixelBufferAdaptor
  private let context: CIContext
  private let colours = CGColorSpace(name: CGColorSpace.itur_709) ?? CGColorSpaceCreateDeviceRGB()

  private let frame: CGRect
  private let window: CGRect
  private let windowMask: CIImage
  private let windowEdge: CIImage

  let startTime: CMTime

  init(firstFrame: CVPixelBuffer, at time: CMTime, context: CIContext) throws {
    self.context = context
    startTime = time

    let width = CGFloat(CVPixelBufferGetWidth(firstFrame))
    let height = CGFloat(CVPixelBufferGetHeight(firstFrame))
    let scale = min(1, Self.longSide / max(width, height))
    // Video needs even sides.
    let size = CGSize(
      width: (width * scale / 2).rounded() * 2, height: (height * scale / 2).rounded() * 2)
    frame = CGRect(origin: .zero, size: size)

    // Core Image counts up from the bottom left.
    let inset = InsetShape.size(in: size)
    let margin = min(size.width, size.height) * 0.04
    window = CGRect(
      x: margin, y: size.height - margin - inset.height, width: inset.width, height: inset.height
    ).integral
    let radius = InsetShape.radius(for: inset)
    windowMask = Self.roundedRectangle(window, radius: radius)
    windowEdge = Self.roundedRectangle(window.insetBy(dx: -3, dy: -3), radius: radius + 3)

    let url = FileManager.default.temporaryDirectory
      .appendingPathComponent("walkthrough-\(UUID().uuidString).mp4")
    writer = try AVAssetWriter(outputURL: url, fileType: .mp4)
    writer.shouldOptimizeForNetworkUse = true

    video = AVAssetWriterInput(
      mediaType: .video,
      outputSettings: [
        AVVideoCodecKey: AVVideoCodecType.h264,
        AVVideoWidthKey: Int(size.width),
        AVVideoHeightKey: Int(size.height),
        AVVideoColorPropertiesKey: [
          AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
          AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
          AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2,
        ],
        AVVideoCompressionPropertiesKey: [
          AVVideoAverageBitRateKey: Self.videoBitrate,
          AVVideoExpectedSourceFrameRateKey: 30,
        ],
      ])
    video.expectsMediaDataInRealTime = true
    adaptor = AVAssetWriterInputPixelBufferAdaptor(
      assetWriterInput: video,
      sourcePixelBufferAttributes: [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
        kCVPixelBufferWidthKey as String: Int(size.width),
        kCVPixelBufferHeightKey as String: Int(size.height),
        kCVPixelBufferIOSurfacePropertiesKey as String: [String: Any](),
      ])

    audio = AVAssetWriterInput(
      mediaType: .audio,
      outputSettings: [
        AVFormatIDKey: kAudioFormatMPEG4AAC,
        AVSampleRateKey: 44_100,
        AVNumberOfChannelsKey: 1,
        AVEncoderBitRateKey: 64_000,
      ])
    audio.expectsMediaDataInRealTime = true

    guard writer.canAdd(video), writer.canAdd(audio) else {
      throw DualCameraError("The recording could not be set up")
    }
    writer.add(video)
    writer.add(audio)
    guard writer.startWriting() else {
      throw writer.error ?? DualCameraError("The recording could not start")
    }
    writer.startSession(atSourceTime: time)
  }

  /// Something went wrong that no later frame can fix, such as a full phone.
  var hasFailed: Bool { writer.status == .failed }

  func appendVideo(back: CVPixelBuffer, front: CVPixelBuffer?, at time: CMTime) {
    guard writer.status == .writing, video.isReadyForMoreMediaData,
      let pool = adaptor.pixelBufferPool
    else { return }
    var target: CVPixelBuffer?
    CVPixelBufferPoolCreatePixelBuffer(nil, pool, &target)
    guard let target else { return }
    context.render(compose(back, front), to: target, bounds: frame, colorSpace: colours)
    adaptor.append(target, withPresentationTime: time)
  }

  func appendAudio(_ sample: CMSampleBuffer) {
    guard writer.status == .writing, audio.isReadyForMoreMediaData,
      CMSampleBufferGetPresentationTimeStamp(sample) >= startTime
    else { return }
    audio.append(sample)
  }

  func finish(_ done: @escaping (Result<URL, Error>) -> Void) {
    guard writer.status == .writing else {
      done(.failure(writer.error ?? DualCameraError("The recording stopped early")))
      return
    }
    video.markAsFinished()
    audio.markAsFinished()
    writer.finishWriting { [writer] in
      if writer.status == .completed {
        done(.success(writer.outputURL))
      } else {
        done(.failure(writer.error ?? DualCameraError("The recording could not be saved")))
      }
    }
  }

  private func compose(_ back: CVPixelBuffer, _ front: CVPixelBuffer?) -> CIImage {
    let base = Self.fill(CIImage(cvPixelBuffer: back), frame)
    guard let front else { return base }
    let blend = CIFilter.blendWithMask()
    blend.inputImage = Self.fill(CIImage(cvPixelBuffer: front), window)
    blend.backgroundImage = windowEdge.composited(over: base)
    blend.maskImage = windowMask
    return blend.outputImage?.cropped(to: frame) ?? base
  }

  /// `image` scaled to cover `box`, centred, with what hangs over cut off.
  private static func fill(_ image: CIImage, _ box: CGRect) -> CIImage {
    let size = image.extent.size
    let scale = max(box.width / size.width, box.height / size.height)
    return
      image
      .transformed(by: CGAffineTransform(scaleX: scale, y: scale))
      .transformed(
        by: CGAffineTransform(
          translationX: box.midX - size.width * scale / 2,
          y: box.midY - size.height * scale / 2)
      )
      .cropped(to: box)
  }

  private static func roundedRectangle(_ rect: CGRect, radius: CGFloat) -> CIImage {
    let shape = CIFilter.roundedRectangleGenerator()
    shape.extent = rect
    shape.radius = Float(radius)
    shape.color = .white
    return shape.outputImage ?? CIImage(color: .white).cropped(to: rect)
  }
}
