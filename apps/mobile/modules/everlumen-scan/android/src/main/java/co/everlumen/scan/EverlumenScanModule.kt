package co.everlumen.scan

import android.app.Activity
import android.content.Context
import android.graphics.BitmapFactory
import android.net.Uri
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.IOException
import java.util.UUID
import kotlin.concurrent.thread

/**
 * Google's own document scanner and text reader, for the camera's Scan mode.
 *
 * `scanDocument` opens the scanner in Play services: it finds the page by
 * itself, flattens and cleans it, and takes several pages. `recognizeText`
 * reads the words on a page, on the phone.
 */
class EverlumenScanModule : Module() {
  private var pending: Promise? = null

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("EverlumenScan")

    AsyncFunction("scanDocument") { promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) {
        promise.reject("ERR_SCAN_FAILED", "There is no screen to open the scanner over", null)
        return@AsyncFunction
      }
      if (pending != null) {
        promise.reject("ERR_SCAN_BUSY", "The scanner is already open", null)
        return@AsyncFunction
      }
      pending = promise
      val options = GmsDocumentScannerOptions.Builder()
        .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_FULL)
        .setGalleryImportAllowed(true)
        .setPageLimit(PAGE_LIMIT)
        .setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_JPEG)
        .build()
      GmsDocumentScanning.getClient(options).getStartScanIntent(activity)
        .addOnSuccessListener { sender ->
          try {
            activity.startIntentSenderForResult(sender, REQUEST_SCAN, null, 0, 0, 0)
          } catch (e: Exception) {
            settle()?.resolve(outcome("unsupported"))
          }
        }
        // No Play services, or too little memory for the scanner: the app
        // falls back to its own page capture.
        .addOnFailureListener { settle()?.resolve(outcome("unsupported")) }
    }

    OnActivityResult { _, payload ->
      if (payload.requestCode != REQUEST_SCAN) return@OnActivityResult
      val promise = settle() ?: return@OnActivityResult
      val pages = GmsDocumentScanningResult.fromActivityResultIntent(payload.data)?.pages
      if (payload.resultCode != Activity.RESULT_OK || pages.isNullOrEmpty()) {
        promise.resolve(outcome("cancelled"))
        return@OnActivityResult
      }
      val uris = pages.map { it.imageUri }
      thread {
        try {
          promise.resolve(outcome("scanned", uris.map { copyPage(it) }))
        } catch (e: Exception) {
          promise.reject("ERR_SCAN_FAILED", e.message ?: "Could not save the scanned page", e)
        }
      }
    }

    AsyncFunction("recognizeText") { uri: String, promise: Promise ->
      val image = try {
        InputImage.fromFilePath(context, Uri.parse(uri))
      } catch (e: IOException) {
        promise.reject("ERR_TEXT_FAILED", e.message ?: "Could not open this page", e)
        return@AsyncFunction
      }
      val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
      recognizer.process(image)
        .addOnSuccessListener { promise.resolve(it.text) }
        .addOnFailureListener {
          promise.reject("ERR_TEXT_FAILED", it.message ?: "Could not read this page", it)
        }
        .addOnCompleteListener { recognizer.close() }
    }
  }

  private fun settle(): Promise? {
    val promise = pending
    pending = null
    return promise
  }

  private fun outcome(status: String, pages: List<Map<String, Any>> = emptyList()) =
    mapOf("status" to status, "pages" to pages)

  /** Copied into this app's cache: the scanner's own file is only lent. */
  private fun copyPage(source: Uri): Map<String, Any> {
    val folder = File(context.cacheDir, "everlumen-scans").apply { mkdirs() }
    val file = File(folder, "${UUID.randomUUID()}.jpg")
    val input = context.contentResolver.openInputStream(source)
      ?: throw IOException("Could not open the scanned page")
    input.use { from -> file.outputStream().use { to -> from.copyTo(to) } }
    val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.path, size)
    return mapOf(
      "uri" to Uri.fromFile(file).toString(),
      "width" to size.outWidth,
      "height" to size.outHeight,
    )
  }

  private companion object {
    const val REQUEST_SCAN = 48217
    const val PAGE_LIMIT = 30
  }
}
