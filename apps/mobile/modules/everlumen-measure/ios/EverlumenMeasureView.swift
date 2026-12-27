import ARKit
import CoreImage
import ExpoModulesCore
import SceneKit
import UIKit

/// The live camera with a ruler on it.
///
/// Two ways to measure, both landing on real surfaces through the LiDAR depth:
/// drag a finger from one side to the other, or point the middle dot at each
/// side and add a point. Points are kept in the room, not on the screen, so a
/// line stays put while the phone moves.
public final class EverlumenMeasureView: ExpoView, ARSessionDelegate {
  private struct Measurement {
    let from: simd_float3
    let to: simd_float3
    var metres: Float { simd_distance(from, to) }
  }

  private struct Drag {
    let start: CGPoint
    var finger: CGPoint
    var anchor: simd_float3?
    var end: simd_float3?
    var moved = false
  }

  private enum Reading {
    case surface(simd_float3)
    case tooFar
    case nothing
  }

  /// LiDAR is rated to about five metres.
  private static let maxMetres: Float = 5
  private static let dragSlop: CGFloat = 12
  private static let ink = UIColor(red: 0xef / 255, green: 0x44 / 255, blue: 0x44 / 255, alpha: 1)

  let onMeasureState = EventDispatcher()

  private let sceneView = ARSCNView(frame: .zero)
  private let halo = CAShapeLayer()
  private let ruler = CAShapeLayer()
  private let dots = CAShapeLayer()
  private let reticle = CAShapeLayer()
  private var chips: [UILabel] = []
  private let ciContext = CIContext()
  private let tick = UIImpactFeedbackGenerator(style: .light)

  private var active = false
  private var running = false
  private var failed = false
  private var lines: [Measurement] = []
  private var pending: simd_float3?
  private var drag: Drag?
  /// Where the middle dot is resting, when it is on something measurable.
  private var aim: simd_float3?

  private var sentState: (String, Bool, Int)?
  private var nextState = ""
  private var nextStateSince: TimeInterval = 0
  private var shownState = "starting"

  public required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true
    backgroundColor = .black
    isMultipleTouchEnabled = false

    // Touches are this view's: the scene under it only shows the camera.
    sceneView.isUserInteractionEnabled = false
    sceneView.session.delegate = self
    addSubview(sceneView)

    for (layer, colour, width) in [
      (halo, UIColor.white.withAlphaComponent(0.9), CGFloat(7)),
      (ruler, Self.ink, CGFloat(4)),
    ] {
      layer.strokeColor = colour.cgColor
      layer.lineWidth = width
      layer.lineCap = .round
      layer.fillColor = nil
      self.layer.addSublayer(layer)
    }
    dots.fillColor = UIColor.white.cgColor
    dots.strokeColor = Self.ink.cgColor
    dots.lineWidth = 3
    layer.addSublayer(dots)
    reticle.fillColor = nil
    reticle.lineWidth = 2
    layer.addSublayer(reticle)
  }

  public override func layoutSubviews() {
    super.layoutSubviews()
    sceneView.frame = bounds
    for layer in [halo, ruler, dots, reticle] { layer.frame = bounds }
  }

  public override func didMoveToWindow() {
    super.didMoveToWindow()
    updateRunning()
  }

  // MARK: - Session

  func setActive(_ value: Bool) {
    active = value
    updateRunning()
  }

  private func updateRunning() {
    let wanted = active && window != nil
    guard wanted != running else { return }
    running = wanted
    if wanted { start() } else { sceneView.session.pause() }
  }

  private func start() {
    reset()
    guard ARWorldTrackingConfiguration.supportsFrameSemantics(.sceneDepth) else {
      failed = true
      report("failed", at: 0, now: true)
      return
    }
    failed = false
    let config = ARWorldTrackingConfiguration()
    config.frameSemantics =
      ARWorldTrackingConfiguration.supportsFrameSemantics(.smoothedSceneDepth)
      ? .smoothedSceneDepth : .sceneDepth
    sceneView.session.run(config, options: [.resetTracking, .removeExistingAnchors])
    tick.prepare()
    report("starting", at: 0, now: true)
  }

  private func reset() {
    lines = []
    pending = nil
    drag = nil
    aim = nil
  }

  public func session(_ session: ARSession, didFailWithError error: Error) {
    failed = true
    reset()
    report("failed", at: 0, now: true)
  }

  /// After a call or a trip to another app the room is no longer known, so the
  /// points in it mean nothing.
  public func sessionInterruptionEnded(_ session: ARSession) {
    if running { start() }
  }

  public func session(_ session: ARSession, didUpdate frame: ARFrame) {
    guard running, !failed, bounds.width > 0 else { return }
    let grid = DepthGrid(frame: frame)
    let centre = CGPoint(x: bounds.midX, y: bounds.midY)
    let reading = read(centre, frame: frame, grid: grid)
    if case .surface(let point) = reading { aim = point } else { aim = nil }

    if var current = drag {
      if case .surface(let point) = read(current.finger, frame: frame, grid: grid) {
        if current.anchor == nil { current.anchor = point }
        current.end = point
      }
      drag = current
    }

    draw(frame)
    report(state(frame, reading), at: frame.timestamp)
  }

  private func state(_ frame: ARFrame, _ reading: Reading) -> String {
    switch frame.camera.trackingState {
    case .notAvailable: return "starting"
    case .limited(.excessiveMotion): return "moving"
    case .limited(.insufficientFeatures): return "dim"
    case .limited: return "starting"
    case .normal: break
    }
    switch reading {
    case .surface: return "ready"
    case .tooFar: return "tooFar"
    case .nothing: return "noReading"
    }
  }

  /// Tell the app what to say. A state has to last a moment before it counts,
  /// so the words do not flicker as the dot crosses an edge.
  private func report(_ state: String, at time: TimeInterval, now: Bool = false) {
    if state != nextState {
      nextState = state
      nextStateSince = time
    }
    if now || time - nextStateSince >= 0.35 { shownState = state }
    let current = (shownState, pending != nil, lines.count)
    if let sent = sentState, sent == current { return }
    sentState = current
    onMeasureState(["state": current.0, "pending": current.1, "count": current.2])
  }

  // MARK: - Where a point on the screen is in the room

  private var orientation: UIInterfaceOrientation {
    let current = window?.windowScene?.interfaceOrientation ?? .portrait
    return current == .unknown ? .portrait : current
  }

  private func read(_ point: CGPoint, frame: ARFrame, grid: DepthGrid?) -> Reading {
    guard let grid else { return .nothing }
    let toImage = frame.displayTransform(for: orientation, viewportSize: bounds.size).inverted()
    let onImage = CGPoint(x: point.x / bounds.width, y: point.y / bounds.height)
      .applying(toImage)
    guard let distance = grid.distance(at: onImage) else { return .nothing }
    guard distance <= Self.maxMetres else { return .tooFar }

    let size = frame.camera.imageResolution
    let k = frame.camera.intrinsics
    let u = Float(onImage.x * size.width)
    let v = Float(onImage.y * size.height)
    // The camera looks down -z, with y up; the picture has y down.
    let local = simd_float4(
      (u - k[2][0]) / k[0][0] * distance,
      -(v - k[2][1]) / k[1][1] * distance,
      -distance,
      1)
    let world = simd_mul(frame.camera.transform, local)
    return .surface(simd_float3(world.x, world.y, world.z))
  }

  private func project(_ point: simd_float3, _ camera: ARCamera, into size: CGSize) -> CGPoint? {
    let local = simd_mul(camera.transform.inverse, simd_float4(point, 1))
    guard local.z < -0.02 else { return nil }
    return camera.projectPoint(point, orientation: orientation, viewportSize: size)
  }

  // MARK: - Measuring

  private var canPlace: Bool {
    guard running, !failed, let state = sceneView.session.currentFrame?.camera.trackingState else {
      return false
    }
    switch state {
    case .normal, .limited(.excessiveMotion), .limited(.insufficientFeatures): return true
    default: return false
    }
  }

  func addPointAtCentre() {
    guard let aim else { return }
    place(aim)
  }

  private func place(_ point: simd_float3) {
    guard canPlace else { return }
    if let from = pending {
      lines.append(Measurement(from: from, to: point))
      pending = nil
    } else {
      pending = point
    }
    tick.impactOccurred()
  }

  func undo() {
    if pending != nil {
      pending = nil
    } else if !lines.isEmpty {
      lines.removeLast()
    }
  }

  public override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) {
    guard let point = touches.first?.location(in: self), canPlace else { return }
    drag = Drag(start: point, finger: point)
    if let frame = sceneView.session.currentFrame,
      case .surface(let surface) = read(point, frame: frame, grid: DepthGrid(frame: frame))
    {
      drag?.anchor = surface
      drag?.end = surface
    }
  }

  public override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent?) {
    guard let point = touches.first?.location(in: self), var current = drag else { return }
    current.finger = point
    if hypot(point.x - current.start.x, point.y - current.start.y) > Self.dragSlop, !current.moved {
      current.moved = true
      // A drag is a whole measurement of its own.
      pending = nil
      tick.impactOccurred()
    }
    drag = current
  }

  public override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent?) {
    guard let current = drag else { return }
    drag = nil
    guard let anchor = current.anchor, let end = current.end else { return }
    if current.moved {
      lines.append(Measurement(from: anchor, to: end))
      tick.impactOccurred()
    } else {
      place(end)
    }
  }

  public override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent?) {
    drag = nil
  }

  /// The line still being made: under the finger, or from the first point to
  /// the middle dot.
  private var liveLine: Measurement? {
    if let drag, drag.moved, let from = drag.anchor, let to = drag.end {
      return Measurement(from: from, to: to)
    }
    if let pending, let aim { return Measurement(from: pending, to: aim) }
    return nil
  }

  // MARK: - Drawing

  private func draw(_ frame: ARFrame) {
    let path = UIBezierPath()
    let ends = UIBezierPath()
    var used = 0
    func dot(_ at: CGPoint) {
      ends.append(
        UIBezierPath(arcCenter: at, radius: 7, startAngle: 0, endAngle: .pi * 2, clockwise: true))
    }

    CATransaction.begin()
    CATransaction.setDisableActions(true)
    for line in lines + [liveLine].compactMap({ $0 }) {
      guard let from = project(line.from, frame.camera, into: bounds.size),
        let to = project(line.to, frame.camera, into: bounds.size)
      else { continue }
      path.move(to: from)
      path.addLine(to: to)
      dot(from)
      dot(to)
      let chip = self.chip(used)
      used += 1
      chip.text = Self.label(metres: line.metres)
      let fit = chip.intrinsicContentSize
      chip.bounds = CGRect(x: 0, y: 0, width: fit.width + 20, height: fit.height + 10)
      chip.center = CGPoint(x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 - 30)
      chip.isHidden = false
    }
    if liveLine == nil, let pending,
      let at = project(pending, frame.camera, into: bounds.size)
    {
      dot(at)
    }
    for index in used..<max(used, chips.count) { chips[index].isHidden = true }
    halo.path = path.cgPath
    ruler.path = path.cgPath
    dots.path = ends.cgPath

    let centre = CGPoint(x: bounds.midX, y: bounds.midY)
    let aiming = UIBezierPath(
      arcCenter: centre, radius: 22, startAngle: 0, endAngle: .pi * 2, clockwise: true)
    aiming.append(
      UIBezierPath(arcCenter: centre, radius: 2, startAngle: 0, endAngle: .pi * 2, clockwise: true))
    reticle.path = aiming.cgPath
    reticle.strokeColor = UIColor.white.withAlphaComponent(aim == nil ? 0.35 : 1).cgColor
    reticle.isHidden = drag?.moved == true
    CATransaction.commit()
  }

  private func chip(_ index: Int) -> UILabel {
    if index < chips.count { return chips[index] }
    let label = UILabel()
    label.font = .monospacedDigitSystemFont(ofSize: 17, weight: .bold)
    label.textColor = .white
    label.textAlignment = .center
    label.backgroundColor = UIColor.black.withAlphaComponent(0.78)
    label.layer.cornerRadius = 10
    label.clipsToBounds = true
    addSubview(label)
    chips.append(label)
    return label
  }

  /// The same words as `formatInches` in the app's `annotator/model.ts`.
  private static func label(metres: Float) -> String {
    let inches = Double(metres) / 0.0254
    var feet = Int(inches / 12)
    var rest = inches - Double(feet) * 12
    if feet > 0, rest >= 11.5 {
      feet += 1
      rest = 0
    }
    let part = String(format: rest >= 10 ? "%.0f\"" : "%.1f\"", rest)
    let imperial = feet > 0 ? "\(feet)' \(part)" : part
    let cm = inches * 2.54
    let metric = cm >= 100 ? String(format: "%.2f m", cm / 100) : String(format: "%.1f cm", cm)
    return "\(imperial)  ·  \(metric)"
  }

  // MARK: - The photo

  /// The picture on screen now, upright, with its lines in its own pixels and
  /// its depth, so more can be measured on it afterwards.
  func capture(_ promise: Promise) {
    guard running, !failed, let frame = sceneView.session.currentFrame else {
      promise.reject("ERR_MEASURE_NOT_READY", "The camera is still starting")
      return
    }
    let turn = orientation
    let sensor = frame.camera.imageResolution
    let size =
      turn.isPortrait ? CGSize(width: sensor.height, height: sensor.width) : sensor
    let frameBounds = CGRect(origin: .zero, size: size)

    // The line in hand counts: its number was on screen when the shutter went.
    let all = lines + [liveLine].compactMap { $0 }
    let placed: [[String: Any]] = all.compactMap { line in
      guard let from = project(line.from, frame.camera, into: size),
        let to = project(line.to, frame.camera, into: size),
        frameBounds.contains(from), frameBounds.contains(to)
      else { return nil }
      return [
        "from": ["x": Double(from.x), "y": Double(from.y)],
        "to": ["x": Double(to.x), "y": Double(to.y)],
        "inches": Double(line.metres) / 0.0254,
      ]
    }
    let missed = all.count - placed.count

    let k = frame.camera.intrinsics
    let (fx, fy) = (Double(k[0][0]), Double(k[1][1]))
    let (cx, cy) = (Double(k[2][0]), Double(k[2][1]))
    let (w, h) = (Double(sensor.width), Double(sensor.height))
    // The picture comes in the sensor's orientation; turn it, and the lens
    // numbers with it, to how the phone was held.
    let lens: [Double]
    let exif: CGImagePropertyOrientation
    switch turn {
    case .landscapeRight:
      lens = [fx, fy, cx, cy]
      exif = .up
    case .landscapeLeft:
      lens = [fx, fy, w - cx, h - cy]
      exif = .down
    case .portraitUpsideDown:
      lens = [fy, fx, cy, w - cx]
      exif = .left
    default:
      lens = [fy, fx, h - cy, cx]
      exif = .right
    }

    let picture = CIImage(cvPixelBuffer: frame.capturedImage).oriented(exif)
    let grid = DepthGrid(frame: frame)
    let context = ciContext
    DispatchQueue.global(qos: .userInitiated).async {
      let url = FileManager.default.temporaryDirectory
        .appendingPathComponent("measure-\(UUID().uuidString).jpg")
      let quality = CIImageRepresentationOption(
        rawValue: kCGImageDestinationLossyCompressionQuality as String)
      do {
        guard let colours = CGColorSpace(name: CGColorSpace.sRGB),
          let jpeg = context.jpegRepresentation(
            of: picture, colorSpace: colours, options: [quality: 0.95])
        else {
          promise.reject("ERR_MEASURE_PHOTO", "The photo could not be made")
          return
        }
        try jpeg.write(to: url)
      } catch {
        promise.reject("ERR_MEASURE_PHOTO", error.localizedDescription)
        return
      }
      var result: [String: Any] = [
        "uri": url.absoluteString,
        "width": Int(size.width),
        "height": Int(size.height),
        "lines": placed,
        "missed": missed,
      ]
      if let upright = grid?.uprightMillimetres(turn) {
        result["depth"] = [
          "cols": upright.cols,
          "rows": upright.rows,
          "fx": lens[0],
          "fy": lens[1],
          "cx": lens[2],
          "cy": lens[3],
          "data": upright.data.base64EncodedString(),
        ]
      }
      promise.resolve(result)
    }
  }
}
