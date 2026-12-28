package co.everlumen.measure

import android.media.Image
import java.nio.ByteOrder

/**
 * One frame's depth in millimetres, in the camera sensor's own orientation.
 * 0 where ARCore has no answer.
 */
internal class DepthGrid(val cols: Int, val rows: Int, private val mm: IntArray) {
  fun at(col: Int, row: Int): Int = mm[row * cols + col]

  /** The one cell at a point given as 0..1 across the picture, or 0. */
  fun nearest(x: Float, y: Float): Int {
    if (!(x >= 0f && x < 1f && y >= 0f && y < 1f)) return 0
    return at((x * cols).toInt(), (y * rows).toInt())
  }

  /**
   * Distance in metres at a point given as 0..1 across the picture, or null.
   *
   * The same rule as `depthAt` in the app's `annotator/depth.ts`, so a line
   * keeps its number when an end is nudged on the photo afterwards.
   */
  fun distance(x: Float, y: Float): Float? {
    if (!(x >= 0f && x < 1f && y >= 0f && y < 1f)) return null
    val col = (x * cols).toInt()
    val row = (y * rows).toInt()
    val near = ArrayList<Int>(9)
    for (r in maxOf(0, row - 1)..minOf(rows - 1, row + 1)) {
      for (c in maxOf(0, col - 1)..minOf(cols - 1, col + 1)) {
        val value = at(c, r)
        if (value > 0) near.add(value)
      }
    }
    if (near.size < 3) return null
    near.sort()
    val middle = near[near.size / 2]
    // Cells that disagree are straddling an edge: take the nearer surface,
    // which is the thing being measured rather than what is behind it.
    val flat = near.last() - near.first() <= middle * 0.05f
    return (if (flat) middle else near[near.size / 4]) / 1000f
  }

  companion object {
    fun read(image: Image): DepthGrid {
      val plane = image.planes[0]
      val data = plane.buffer.order(ByteOrder.LITTLE_ENDIAN)
      val cols = image.width
      val rows = image.height
      val mm = IntArray(cols * rows)
      for (row in 0 until rows) {
        for (col in 0 until cols) {
          val at = row * plane.rowStride + col * plane.pixelStride
          mm[row * cols + col] = data.getShort(at).toInt() and 0xffff
        }
      }
      return DepthGrid(cols, rows, mm)
    }
  }
}
