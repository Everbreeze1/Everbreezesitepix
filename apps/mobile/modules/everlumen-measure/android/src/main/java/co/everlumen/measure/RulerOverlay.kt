package co.everlumen.measure

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.PointF
import android.graphics.RectF
import android.graphics.Typeface
import android.view.View

/** What is drawn over the camera's picture, in view pixels. */
internal class Ruler(
  val lines: List<Line>,
  val pending: PointF?,
  /** The middle dot is on something that can be measured. */
  val aiming: Boolean,
  val showDot: Boolean,
) {
  class Line(val from: PointF, val to: PointF, val label: String)
}

/** The lines, their sizes and the middle dot, looking as they do on iPhone. */
internal class RulerOverlay(context: Context) : View(context) {
  private val dp = resources.displayMetrics.density
  private val halo = stroke(Color.argb(230, 255, 255, 255), 7f)
  private val ink = stroke(INK, 4f)
  private val dotFill = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE }
  private val dotEdge = stroke(INK, 3f)
  private val reticle = stroke(Color.WHITE, 2f)
  private val chip = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.argb(199, 0, 0, 0) }
  private val words = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    color = Color.WHITE
    textSize = 17 * dp
    typeface = Typeface.DEFAULT_BOLD
    textAlign = Paint.Align.CENTER
  }
  private val box = RectF()

  var ruler: Ruler? = null
    set(value) {
      field = value
      invalidate()
    }

  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    val ruler = ruler ?: return
    for (paint in arrayOf(halo, ink)) {
      for (line in ruler.lines) {
        canvas.drawLine(line.from.x, line.from.y, line.to.x, line.to.y, paint)
      }
    }
    for (line in ruler.lines) {
      dot(canvas, line.from)
      dot(canvas, line.to)
    }
    ruler.pending?.let { dot(canvas, it) }
    for (line in ruler.lines) {
      val x = (line.from.x + line.to.x) / 2
      val y = (line.from.y + line.to.y) / 2 - 30 * dp
      val half = words.measureText(line.label) / 2 + 10 * dp
      box.set(x - half, y - 16 * dp, x + half, y + 16 * dp)
      canvas.drawRoundRect(box, 10 * dp, 10 * dp, chip)
      canvas.drawText(line.label, x, y - (words.ascent() + words.descent()) / 2, words)
    }
    if (ruler.showDot) {
      reticle.alpha = if (ruler.aiming) 255 else 90
      canvas.drawCircle(width / 2f, height / 2f, 22 * dp, reticle)
      canvas.drawCircle(width / 2f, height / 2f, 2 * dp, reticle)
    }
  }

  private fun dot(canvas: Canvas, at: PointF) {
    canvas.drawCircle(at.x, at.y, 7 * dp, dotFill)
    canvas.drawCircle(at.x, at.y, 7 * dp, dotEdge)
  }

  private fun stroke(colour: Int, width: Float) = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    color = colour
    style = Paint.Style.STROKE
    strokeWidth = width * dp
    strokeCap = Paint.Cap.ROUND
  }

  private companion object {
    val INK = Color.rgb(0xef, 0x44, 0x44)
  }
}
