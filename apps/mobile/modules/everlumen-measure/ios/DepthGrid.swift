import ARKit

/// One frame's LiDAR depth, in the camera sensor's own orientation. A cell the
/// sensor was not sure of reads 0.
struct DepthGrid {
  let cols: Int
  let rows: Int
  private let metres: [Float]

  init?(frame: ARFrame) {
    guard let depth = frame.smoothedSceneDepth ?? frame.sceneDepth else { return nil }
    let map = depth.depthMap
    let cols = CVPixelBufferGetWidth(map)
    let rows = CVPixelBufferGetHeight(map)
    CVPixelBufferLockBaseAddress(map, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(map, .readOnly) }
    guard let base = CVPixelBufferGetBaseAddress(map) else { return nil }
    let stride = CVPixelBufferGetBytesPerRow(map)

    var values = [Float](repeating: 0, count: cols * rows)
    for row in 0..<rows {
      let line = base.advanced(by: row * stride).assumingMemoryBound(to: Float32.self)
      for col in 0..<cols where line[col].isFinite {
        values[row * cols + col] = line[col]
      }
    }

    if let confidence = depth.confidenceMap {
      CVPixelBufferLockBaseAddress(confidence, .readOnly)
      defer { CVPixelBufferUnlockBaseAddress(confidence, .readOnly) }
      if let sure = CVPixelBufferGetBaseAddress(confidence),
        CVPixelBufferGetWidth(confidence) == cols, CVPixelBufferGetHeight(confidence) == rows
      {
        let sureStride = CVPixelBufferGetBytesPerRow(confidence)
        for row in 0..<rows {
          let line = sure.advanced(by: row * sureStride).assumingMemoryBound(to: UInt8.self)
          for col in 0..<cols where Int(line[col]) < ARConfidenceLevel.medium.rawValue {
            values[row * cols + col] = 0
          }
        }
      }
    }

    self.cols = cols
    self.rows = rows
    metres = values
  }

  func at(col: Int, row: Int) -> Float { metres[row * cols + col] }

  /// Distance at a point given as 0...1 across the sensor's picture, or nil.
  ///
  /// The same rule as `depthAt` in the app's `annotator/depth.ts`, so a line
  /// keeps its number when an end is nudged on the photo afterwards.
  func distance(at point: CGPoint) -> Float? {
    guard point.x >= 0, point.x < 1, point.y >= 0, point.y < 1 else { return nil }
    let col = Int(point.x * CGFloat(cols))
    let row = Int(point.y * CGFloat(rows))
    var near: [Float] = []
    for r in max(0, row - 1)...min(rows - 1, row + 1) {
      for c in max(0, col - 1)...min(cols - 1, col + 1) {
        let value = at(col: c, row: r)
        if value > 0 { near.append(value) }
      }
    }
    guard near.count >= 3 else { return nil }
    near.sort()
    let middle = near[near.count / 2]
    // Cells that disagree are straddling an edge: take the nearer surface,
    // which is the thing being measured rather than what is behind it.
    let flat = near[near.count - 1] - near[0] <= middle * 0.05
    return flat ? middle : near[near.count / 4]
  }

  /// The grid turned upright, in millimetres (0 where unsure), as little-endian
  /// 16-bit numbers.
  func uprightMillimetres(_ orientation: UIInterfaceOrientation) -> (cols: Int, rows: Int, data: Data) {
    let turned = orientation.isPortrait
    let outCols = turned ? rows : cols
    let outRows = turned ? cols : rows
    var out = [UInt16](repeating: 0, count: outCols * outRows)
    for r in 0..<outRows {
      for c in 0..<outCols {
        let value: Float
        switch orientation {
        case .landscapeRight: value = at(col: c, row: r)
        case .landscapeLeft: value = at(col: cols - 1 - c, row: rows - 1 - r)
        case .portraitUpsideDown: value = at(col: cols - 1 - r, row: c)
        default: value = at(col: r, row: rows - 1 - c)
        }
        out[r * outCols + c] = UInt16(min(65535, max(0, value * 1000))).littleEndian
      }
    }
    return (outCols, outRows, out.withUnsafeBytes { Data($0) })
  }
}
