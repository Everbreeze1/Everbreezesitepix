package co.everlumen.measure

import android.content.Context
import com.google.ar.core.ArCoreApk
import com.google.ar.core.Config
import com.google.ar.core.Session
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlin.concurrent.thread

/**
 * Live measuring for the camera's Measure mode, on an Android phone that ARCore
 * can work out depth on.
 *
 * The same view, events and functions as the iPhone half. The difference is the
 * numbers: Android phones have no LiDAR, so distance is worked out from the
 * camera as the phone moves, and every size here is an estimate.
 */
class EverlumenMeasureModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("EverlumenMeasure")

    // Answered by `checkSupport`, because ARCore cannot say at once.
    Function("isSupported") { false }

    /**
     * Whether this phone can measure. "maybe" is a phone ARCore supports that
     * has not got Google Play Services for AR yet: opening Measure asks for it.
     */
    AsyncFunction("checkSupport") { promise: Promise ->
      thread {
        promise.resolve(
          try {
            support()
          } catch (e: Throwable) {
            "no"
          }
        )
      }
    }

    View(EverlumenMeasureView::class) {
      Events("onMeasureState")

      Prop("active") { view: EverlumenMeasureView, active: Boolean ->
        view.setActive(active)
      }

      AsyncFunction("addPoint") { view: EverlumenMeasureView ->
        view.addPointAtCentre()
      }.runOnQueue(Queues.MAIN)

      AsyncFunction("undo") { view: EverlumenMeasureView ->
        view.undo()
      }.runOnQueue(Queues.MAIN)

      AsyncFunction("capture") { view: EverlumenMeasureView, promise: Promise ->
        view.capture(promise)
      }.runOnQueue(Queues.MAIN)

      OnViewDestroys { view: EverlumenMeasureView ->
        view.release()
      }
    }
  }

  private fun support(): String {
    val api = ArCoreApk.getInstance()
    var answer = api.checkAvailability(context)
    var tries = 0
    while (answer.isTransient && tries < 25) {
      Thread.sleep(200)
      answer = api.checkAvailability(context)
      tries += 1
    }
    return when (answer) {
      ArCoreApk.Availability.SUPPORTED_INSTALLED -> {
        // Only a session can say whether this model has depth.
        val session = Session(context)
        try {
          if (session.isDepthModeSupported(Config.DepthMode.AUTOMATIC)) "yes" else "no"
        } finally {
          session.close()
        }
      }
      ArCoreApk.Availability.SUPPORTED_NOT_INSTALLED,
      ArCoreApk.Availability.SUPPORTED_APK_TOO_OLD -> "maybe"
      else -> "no"
    }
  }
}
