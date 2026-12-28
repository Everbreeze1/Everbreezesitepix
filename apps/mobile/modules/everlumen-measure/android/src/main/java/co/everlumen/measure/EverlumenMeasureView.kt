package co.everlumen.measure

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.graphics.PointF
import android.opengl.GLES20
import android.opengl.GLSurfaceView
import android.opengl.Matrix
import android.os.SystemClock
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.View
import com.google.ar.core.ArCoreApk
import com.google.ar.core.Camera
import com.google.ar.core.CameraConfig
import com.google.ar.core.CameraConfigFilter
import com.google.ar.core.Config
import com.google.ar.core.Coordinates2d
import com.google.ar.core.Frame
import com.google.ar.core.Session
import com.google.ar.core.TrackingFailureReason
import com.google.ar.core.TrackingState
import com.google.ar.core.exceptions.CameraNotAvailableException
import com.google.ar.core.exceptions.NotYetAvailableException
import com.google.ar.core.exceptions.SessionPausedException
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.Promise
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.util.Locale
import javax.microedition.khronos.egl.EGLConfig
import javax.microedition.khronos.opengles.GL10
import kotlin.concurrent.thread
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.roundToInt
import kotlin.math.sqrt

/**
 * The live camera with a ruler on it, the Android half of
 * `EverlumenMeasureView.swift`: drag from one side to the other, or point the
 * middle dot at each side and add a point.
 *
 * Distance comes from ARCore's depth, which it works out as the phone moves.
 * Sizes are whole inches with a "≈", because closer than that would be a claim
 * the phone cannot back up.
 *
 * ARCore is driven from the GL thread (`onDrawFrame`) and touches arrive on the
 * main one, so everything they share is changed under `lock`.
 */
@SuppressLint("ViewConstructor")
class EverlumenMeasureView(context: Context, appContext: AppContext) :
  ExpoView(context, appContext), GLSurfaceView.Renderer {

  private class Measurement(val from: FloatArray, val to: FloatArray) {
    val metres: Float
      get() {
        val x = to[0] - from[0]
        val y = to[1] - from[1]
        val z = to[2] - from[2]
        return sqrt(x * x + y * y + z * z)
      }
  }

  private class Drag(val start: PointF) {
    var finger = start
    var anchor: FloatArray? = null
    var end: FloatArray? = null
    var moved = false

    /** The finger is up, and the next frame turns this into a line. */
    var lifted = false
  }

  private sealed class Reading {
    class Surface(val point: FloatArray) : Reading()
    object TooFar : Reading()
    object Nothing : Reading()
  }

  private val onMeasureState by EventDispatcher()

  private val surface = GLSurfaceView(context)
  private val overlay = RulerOverlay(context)
  private val slop = 12 * resources.displayMetrics.density

  // Main thread.
  private var session: Session? = null
  private var active = false
  private var released = false
  private var askedToInstall = false
  private var cameraTries = 0
  private var sentState: Triple<String, Boolean, Int>? = null
  private val retry = Runnable { updateRunning() }

  // GL thread.
  private var background: CameraBackground? = null
  private var namedTexture = 0
  private val view = FloatArray(16)
  private val projection = FloatArray(16)

  // Both, under `lock`.
  private val lock = Any()
  private var live: Session? = null
  private var tracking = false
  private val lines = ArrayList<Measurement>()
  private var pending: FloatArray? = null
  private var drag: Drag? = null
  private var aim: FloatArray? = null
  private var shot: Promise? = null
  private var sized = false
  private var nextState = ""
  private var nextStateSince = 0L
  private var shownState = "starting"

  init {
    setBackgroundColor(Color.BLACK)
    surface.preserveEGLContextOnPause = true
    surface.setEGLContextClientVersion(2)
    surface.setRenderer(this)
    surface.renderMode = GLSurfaceView.RENDERMODE_CONTINUOUSLY
    surface.onPause()
    addView(surface)
    addView(overlay)
  }

  /** React lays out this view, not what is inside it. */
  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
    val width = right - left
    val height = bottom - top
    for (child in arrayOf<View>(surface, overlay)) {
      child.measure(
        MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY),
        MeasureSpec.makeMeasureSpec(height, MeasureSpec.EXACTLY),
      )
      child.layout(0, 0, width, height)
    }
    synchronized(lock) { sized = false }
  }

  // MARK: Session

  fun setActive(value: Boolean) {
    if (active == value) return
    active = value
    cameraTries = 0
    updateRunning()
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    updateRunning()
  }

  override fun onDetachedFromWindow() {
    updateRunning(attached = false)
    super.onDetachedFromWindow()
  }

  override fun onWindowVisibilityChanged(visibility: Int) {
    super.onWindowVisibilityChanged(visibility)
    cameraTries = 0
    updateRunning()
  }

  /** Back from Google Play, which can open over the app without hiding it. */
  override fun onWindowFocusChanged(hasWindowFocus: Boolean) {
    super.onWindowFocusChanged(hasWindowFocus)
    if (hasWindowFocus) updateRunning()
  }

  private fun updateRunning(attached: Boolean = isAttachedToWindow) {
    removeCallbacks(retry)
    val wanted = active && attached && !released && windowVisibility == View.VISIBLE
    val running = synchronized(lock) { live != null }
    if (wanted == running) return
    if (wanted) start() else stop()
  }

  private fun start() {
    val session = session ?: open() ?: return
    try {
      session.resume()
    } catch (e: CameraNotAvailableException) {
      // The ordinary camera can take a moment to let go of it.
      cameraTries += 1
      if (cameraTries < CAMERA_TRIES) postDelayed(retry, CAMERA_RETRY_MS) else fail()
      return
    } catch (e: Exception) {
      fail()
      return
    }
    cameraTries = 0
    synchronized(lock) {
      clear()
      sized = false
      nextState = "starting"
      shownState = "starting"
      live = session
    }
    send()
    surface.onResume()
  }

  /** Null while Google Play is being asked, or when this phone cannot measure. */
  private fun open(): Session? {
    val activity = appContext.currentActivity ?: return null
    try {
      val asked = ArCoreApk.getInstance().requestInstall(activity, !askedToInstall)
      if (asked == ArCoreApk.InstallStatus.INSTALL_REQUESTED) {
        askedToInstall = true
        return null
      }
      val opened = Session(activity)
      if (!opened.isDepthModeSupported(Config.DepthMode.AUTOMATIC)) {
        opened.close()
        fail()
        return null
      }
      // The sharpest still picture this phone gives while measuring.
      opened.getSupportedCameraConfigs(
        CameraConfigFilter(opened).setFacingDirection(CameraConfig.FacingDirection.BACK)
      )
        .filter { it.imageSize.width * it.imageSize.height <= MAX_PIXELS }
        .maxByOrNull { it.imageSize.width * it.imageSize.height }
        ?.let { opened.cameraConfig = it }
      opened.configure(
        Config(opened).apply {
          depthMode = Config.DepthMode.AUTOMATIC
          focusMode = Config.FocusMode.AUTO
          updateMode = Config.UpdateMode.LATEST_CAMERA_IMAGE
          lightEstimationMode = Config.LightEstimationMode.DISABLED
          planeFindingMode = Config.PlaneFindingMode.DISABLED
        }
      )
      session = opened
      return opened
    } catch (e: Exception) {
      fail()
      return null
    }
  }

  private fun stop() {
    // Waits for the GL thread, so no frame is being read when the session rests.
    surface.onPause()
    val (resting, waiting) = synchronized(lock) {
      val was = live to shot
      live = null
      shot = null
      tracking = false
      clear()
      was
    }
    waiting?.reject("ERR_MEASURE_NOT_READY", "The camera closed", null)
    overlay.ruler = null
    resting?.pause()
  }

  fun release() {
    if (released) return
    released = true
    updateRunning()
    val done = session ?: return
    session = null
    // Closing takes long enough to be seen as a stutter.
    thread { done.close() }
  }

  /** Under `lock`. */
  private fun clear() {
    lines.clear()
    pending = null
    drag = null
    aim = null
  }

  private fun fail() {
    synchronized(lock) {
      clear()
      nextState = "failed"
      shownState = "failed"
    }
    send()
  }

  // MARK: Telling the app what to say

  private fun state(camera: Camera, depth: DepthGrid?, reading: Reading): String {
    if (camera.trackingState != TrackingState.TRACKING) {
      return when (camera.trackingFailureReason) {
        TrackingFailureReason.EXCESSIVE_MOTION -> "moving"
        TrackingFailureReason.INSUFFICIENT_LIGHT -> "dim"
        TrackingFailureReason.INSUFFICIENT_FEATURES -> "noReading"
        TrackingFailureReason.CAMERA_UNAVAILABLE -> "failed"
        else -> "starting"
      }
    }
    // Depth needs the phone to have moved a little first.
    if (depth == null) return "starting"
    return when (reading) {
      is Reading.Surface -> "ready"
      Reading.TooFar -> "tooFar"
      Reading.Nothing -> "noReading"
    }
  }

  /**
   * Under `lock`. A state has to last a moment before it counts, so the words
   * do not flicker as the dot crosses an edge.
   */
  private fun settle(state: String) {
    val now = SystemClock.uptimeMillis()
    if (state != nextState) {
      nextState = state
      nextStateSince = now
    }
    if (now - nextStateSince >= 350) shownState = state
  }

  /** Main thread. */
  private fun send() {
    val current = synchronized(lock) { Triple(shownState, pending != null, lines.size) }
    if (current == sentState) return
    sentState = current
    onMeasureState(
      mapOf("state" to current.first, "pending" to current.second, "count" to current.third)
    )
  }

  // MARK: Measuring

  fun addPointAtCentre() {
    synchronized(lock) { aim?.let { place(it) } }
  }

  fun undo() {
    synchronized(lock) {
      if (pending != null) pending = null else lines.removeLastOrNull()
    }
  }

  /** Under `lock`. */
  private fun place(point: FloatArray) {
    if (!tracking) return
    val from = pending
    if (from != null) {
      lines.add(Measurement(from, point))
      pending = null
    } else {
      pending = point
    }
    tick()
  }

  private fun tick() {
    post { performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY) }
  }

  @SuppressLint("ClickableViewAccessibility")
  override fun onTouchEvent(event: MotionEvent): Boolean {
    val finger = PointF(event.x, event.y)
    synchronized(lock) {
      when (event.actionMasked) {
        MotionEvent.ACTION_DOWN -> {
          parent?.requestDisallowInterceptTouchEvent(true)
          if (tracking) drag = Drag(finger)
        }
        MotionEvent.ACTION_MOVE -> drag?.takeIf { !it.lifted }?.let { current ->
          current.finger = finger
          val travelled = hypot(finger.x - current.start.x, finger.y - current.start.y)
          if (!current.moved && travelled > slop) {
            current.moved = true
            // A drag is a whole measurement of its own.
            pending = null
            tick()
          }
        }
        // Read on the next frame, so a quick tap is measured where it landed.
        MotionEvent.ACTION_UP -> drag?.lifted = true
        MotionEvent.ACTION_CANCEL -> drag = null
      }
    }
    return true
  }

  /** Under `lock`: read under the finger, and finish the drag if it has lifted. */
  private fun follow(frame: Frame, camera: Camera, depth: DepthGrid?) {
    val current = drag ?: return
    val reading = read(current.finger, frame, camera, depth)
    if (reading is Reading.Surface) {
      if (current.anchor == null) current.anchor = reading.point
      current.end = reading.point
    }
    if (!current.lifted) return
    drag = null
    val from = current.anchor ?: return
    val to = current.end ?: return
    if (current.moved) {
      lines.add(Measurement(from, to))
      tick()
    } else {
      place(to)
    }
  }

  /**
   * Under `lock`. The line still being made: under the finger, or from the
   * first point to the middle dot.
   */
  private fun liveLine(): Measurement? {
    drag?.takeIf { it.moved }?.let { current ->
      val from = current.anchor
      val to = current.end
      if (from != null && to != null) return Measurement(from, to)
    }
    val from = pending ?: return null
    return aim?.let { Measurement(from, it) }
  }

  // MARK: Where a point on the screen is in the room

  private fun convert(frame: Frame, from: Coordinates2d, to: Coordinates2d, at: FloatArray) =
    FloatArray(at.size).also { frame.transformCoordinates2d(from, at, to, it) }

  private fun read(at: PointF, frame: Frame, camera: Camera, depth: DepthGrid?): Reading {
    if (depth == null) return Reading.Nothing
    val onView = floatArrayOf(at.x, at.y)
    val onDepth = convert(frame, Coordinates2d.VIEW, Coordinates2d.TEXTURE_NORMALIZED, onView)
    val distance = depth.distance(onDepth[0], onDepth[1]) ?: return Reading.Nothing
    if (distance > MAX_METRES) return Reading.TooFar

    val pixel = convert(frame, Coordinates2d.VIEW, Coordinates2d.IMAGE_PIXELS, onView)
    val lens = camera.imageIntrinsics
    val focal = lens.focalLength
    val centre = lens.principalPoint
    // The camera looks down -z, with y up; the picture has y down.
    val local = floatArrayOf(
      (pixel[0] - centre[0]) / focal[0] * distance,
      -(pixel[1] - centre[1]) / focal[1] * distance,
      -distance,
    )
    return Reading.Surface(camera.pose.transformPoint(local))
  }

  private fun toView(point: FloatArray): PointF? {
    val world = floatArrayOf(point[0], point[1], point[2], 1f)
    val seen = FloatArray(4)
    val clip = FloatArray(4)
    Matrix.multiplyMV(seen, 0, view, 0, world, 0)
    if (seen[2] > -0.02f) return null
    Matrix.multiplyMV(clip, 0, projection, 0, seen, 0)
    if (clip[3] <= 0f) return null
    return PointF(
      (clip[0] / clip[3] + 1) / 2 * width,
      (1 - clip[1] / clip[3]) / 2 * height,
    )
  }

  // MARK: Drawing

  override fun onSurfaceCreated(gl: GL10?, config: EGLConfig?) {
    GLES20.glClearColor(0f, 0f, 0f, 1f)
    background = CameraBackground()
    namedTexture = 0
  }

  override fun onSurfaceChanged(gl: GL10?, width: Int, height: Int) {
    GLES20.glViewport(0, 0, width, height)
    synchronized(lock) { sized = false }
  }

  override fun onDrawFrame(gl: GL10?) {
    GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT)
    val background = background ?: return
    synchronized(lock) {
      val session = live ?: return
      if (width == 0 || height == 0) return
      if (!sized) {
        session.setDisplayGeometry(display?.rotation ?: 0, width, height)
        sized = true
      }
      if (namedTexture != background.texture) {
        session.setCameraTextureName(background.texture)
        namedTexture = background.texture
      }
      val frame = try {
        session.update()
      } catch (e: CameraNotAvailableException) {
        settle("failed")
        post { send() }
        return
      } catch (e: SessionPausedException) {
        return
      }
      background.draw(frame)
      val camera = frame.camera
      tracking = camera.trackingState == TrackingState.TRACKING
      val depth = if (tracking) depth(frame) else null

      val reading =
        if (tracking) read(PointF(width / 2f, height / 2f), frame, camera, depth)
        else Reading.Nothing
      aim = (reading as? Reading.Surface)?.point
      camera.getViewMatrix(view, 0)
      camera.getProjectionMatrix(projection, 0, 0.05f, 50f)
      if (tracking) follow(frame, camera, depth)
      settle(state(camera, depth, reading))

      val ruler = if (tracking) ruler() else Ruler(emptyList(), null, aiming = false, showDot = true)
      post {
        // Stopped since this frame was drawn: leave the picture clear.
        if (synchronized(lock) { live != null }) overlay.ruler = ruler
        send()
      }

      shot?.let { promise ->
        shot = null
        take(promise, frame, camera, depth)
      }
    }
  }

  private fun depth(frame: Frame): DepthGrid? = try {
    frame.acquireDepthImage16Bits().use { DepthGrid.read(it) }
  } catch (e: NotYetAvailableException) {
    null
  }

  /** Under `lock`. */
  private fun ruler(): Ruler {
    val making = liveLine()
    val drawn = (lines + listOfNotNull(making)).mapNotNull { line ->
      val from = toView(line.from)
      val to = toView(line.to)
      if (from == null || to == null) null else Ruler.Line(from, to, label(line.metres))
    }
    return Ruler(
      drawn,
      if (making == null) pending?.let { toView(it) } else null,
      aiming = aim != null,
      showDot = drag?.moved != true,
    )
  }

  // MARK: The photo

  /** The picture on screen now, with its lines in its own pixels and its depth. */
  fun capture(promise: Promise) {
    synchronized(lock) {
      if (live != null && tracking && shot == null) {
        shot = promise
        return
      }
    }
    promise.reject("ERR_MEASURE_NOT_READY", "The camera is still starting", null)
  }

  /** GL thread, under `lock`. Only copying is done here; the rest is after. */
  private fun take(promise: Promise, frame: Frame, camera: Camera, depth: DepthGrid?) {
    try {
      val (pixels, width, height) = frame.acquireCameraImage().use { image ->
        Triple(nv21(image), image.width, image.height)
      }
      val upright = Upright(turn(frame, width.toFloat()), width, height)
      val lens = camera.imageIntrinsics
      val focal = lens.focalLength
      val centre = lens.principalPoint
      val fromRoom = camera.pose.inverse()

      fun onPhoto(point: FloatArray): PointF? {
        val local = fromRoom.transformPoint(point)
        if (local[2] > -0.02f) return null
        val at = upright.point(
          centre[0] + focal[0] * local[0] / -local[2],
          centre[1] - focal[1] * local[1] / -local[2],
        )
        val inside = at.x >= 0 && at.y >= 0 && at.x < upright.outWidth && at.y < upright.outHeight
        return if (inside) at else null
      }

      // The line in hand counts: its number was on screen when the shutter went.
      val all = lines + listOfNotNull(liveLine())
      val placed = all.mapNotNull { line ->
        val from = onPhoto(line.from)
        val to = onPhoto(line.to)
        if (from == null || to == null) {
          null
        } else {
          mapOf(
            "from" to mapOf("x" to from.x.toDouble(), "y" to from.y.toDouble()),
            "to" to mapOf("x" to to.x.toDouble(), "y" to to.y.toDouble()),
            "inches" to line.metres / 0.0254,
          )
        }
      }

      val result = mutableMapOf<String, Any>(
        "width" to upright.outWidth,
        "height" to upright.outHeight,
        "lines" to placed,
        "missed" to all.size - placed.size,
        "estimate" to true,
      )
      if (depth != null) {
        val f = upright.focal(focal)
        val c = upright.centre(centre)
        result["depth"] = depthOnPhoto(frame, depth, upright) + mapOf(
          "fx" to f[0].toDouble(),
          "fy" to f[1].toDouble(),
          "cx" to c[0].toDouble(),
          "cy" to c[1].toDouble(),
        )
      }

      thread {
        try {
          result["uri"] = writePhoto(context.cacheDir, pixels, width, height, upright.degrees)
            .toString()
          promise.resolve(result)
        } catch (e: Throwable) {
          promise.reject("ERR_MEASURE_PHOTO", e.message ?: "The photo could not be made", e)
        }
      }
    } catch (e: Exception) {
      promise.reject("ERR_MEASURE_PHOTO", e.message ?: "The photo could not be made", e)
    }
  }

  /** Which way the sensor's picture runs across the screen, as a clockwise turn. */
  private fun turn(frame: Frame, width: Float): Int {
    val along = convert(
      frame,
      Coordinates2d.IMAGE_PIXELS,
      Coordinates2d.VIEW,
      floatArrayOf(0f, 0f, width, 0f),
    )
    val x = along[2] - along[0]
    val y = along[3] - along[1]
    return if (abs(x) >= abs(y)) (if (x >= 0) 0 else 180) else (if (y >= 0) 90 else 270)
  }

  /**
   * The depth laid out over the upright photo. ARCore's depth covers its
   * preview, which can be cropped differently from the photo, so each cell is
   * looked up rather than the grid simply being turned.
   */
  private fun depthOnPhoto(frame: Frame, depth: DepthGrid, upright: Upright): Map<String, Any> {
    val sideways = upright.degrees == 90 || upright.degrees == 270
    val cols = if (sideways) depth.rows else depth.cols
    val rows = if (sideways) depth.cols else depth.rows
    val cells = FloatArray(cols * rows * 2)
    for (row in 0 until rows) {
      for (col in 0 until cols) {
        val at = upright.back(
          (col + 0.5f) / cols * upright.outWidth,
          (row + 0.5f) / rows * upright.outHeight,
        )
        cells[(row * cols + col) * 2] = at.x
        cells[(row * cols + col) * 2 + 1] = at.y
      }
    }
    val onDepth =
      convert(frame, Coordinates2d.IMAGE_PIXELS, Coordinates2d.TEXTURE_NORMALIZED, cells)
    val mm = IntArray(cols * rows) { depth.nearest(onDepth[it * 2], onDepth[it * 2 + 1]) }
    return mapOf("cols" to cols, "rows" to rows, "data" to encodeMillimetres(mm))
  }

  private companion object {
    /** Past this ARCore's depth is too rough to put a number on. */
    const val MAX_METRES = 5f
    const val MAX_PIXELS = 3_200_000
    const val CAMERA_TRIES = 6
    const val CAMERA_RETRY_MS = 400L

    /** The same words as `formatEstimate` in the app's `annotator/model.ts`. */
    fun label(metres: Float): String {
      val inches = (metres / 0.0254f).roundToInt()
      val feet = inches / 12
      val imperial = if (feet > 0) "$feet' ${inches % 12}\"" else "$inches\""
      val metric =
        if (metres >= 0.995f) String.format(Locale.US, "%.2f m", metres)
        else "${(metres * 100).roundToInt()} cm"
      return "≈ $imperial  ·  $metric"
    }
  }
}
