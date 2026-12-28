package co.everlumen.measure

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageFormat
import android.graphics.Matrix
import android.graphics.PointF
import android.graphics.Rect
import android.graphics.YuvImage
import android.media.Image
import android.net.Uri
import android.util.Base64
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.UUID

/**
 * How far the sensor's picture is turned to stand upright, clockwise, and what
 * that does to a point and to the lens numbers.
 */
internal class Upright(val degrees: Int, private val width: Int, private val height: Int) {
  private val turned = degrees == 90 || degrees == 270
  val outWidth = if (turned) height else width
  val outHeight = if (turned) width else height

  /** From the sensor's pixels to the upright photo's. */
  fun point(x: Float, y: Float): PointF = when (degrees) {
    90 -> PointF(height - y, x)
    180 -> PointF(width - x, height - y)
    270 -> PointF(y, width - x)
    else -> PointF(x, y)
  }

  /** From the upright photo's pixels back to the sensor's. */
  fun back(x: Float, y: Float): PointF = when (degrees) {
    90 -> PointF(y, height - x)
    180 -> PointF(width - x, height - y)
    270 -> PointF(width - y, x)
    else -> PointF(x, y)
  }

  fun focal(f: FloatArray): FloatArray = if (turned) floatArrayOf(f[1], f[0]) else f

  fun centre(c: FloatArray): FloatArray = point(c[0], c[1]).let { floatArrayOf(it.x, it.y) }
}

/** A YUV camera picture as NV21 bytes, copied out so the frame can be let go. */
internal fun nv21(image: Image): ByteArray {
  val width = image.width
  val height = image.height
  val out = ByteArray(width * height * 3 / 2)
  val (y, u, v) = image.planes
  val luma = y.buffer
  for (row in 0 until height) {
    luma.position(row * y.rowStride)
    luma.get(out, row * width, width)
  }
  var at = width * height
  for (row in 0 until height / 2) {
    for (col in 0 until width / 2) {
      out[at++] = v.buffer.get(row * v.rowStride + col * v.pixelStride)
      out[at++] = u.buffer.get(row * u.rowStride + col * u.pixelStride)
    }
  }
  return out
}

/** The picture turned upright and written to the cache folder. */
internal fun writePhoto(cache: File, nv21: ByteArray, width: Int, height: Int, degrees: Int): Uri {
  val bytes = ByteArrayOutputStream()
  YuvImage(nv21, ImageFormat.NV21, width, height, null)
    .compressToJpeg(Rect(0, 0, width, height), 95, bytes)
  val file = File(cache, "measure-${UUID.randomUUID()}.jpg")
  if (degrees == 0) {
    file.writeBytes(bytes.toByteArray())
    return Uri.fromFile(file)
  }
  val flat = BitmapFactory.decodeByteArray(bytes.toByteArray(), 0, bytes.size())
    ?: throw IOException("The photo could not be made")
  val turn = Matrix().apply { postRotate(degrees.toFloat()) }
  val upright = Bitmap.createBitmap(flat, 0, 0, width, height, turn, true)
  file.outputStream().use { upright.compress(Bitmap.CompressFormat.JPEG, 95, it) }
  flat.recycle()
  upright.recycle()
  return Uri.fromFile(file)
}

/** Millimetres as the little-endian 16-bit numbers `decodeMillimetres` reads. */
internal fun encodeMillimetres(mm: IntArray): String {
  val bytes = ByteBuffer.allocate(mm.size * 2).order(ByteOrder.LITTLE_ENDIAN)
  for (value in mm) bytes.putShort(value.coerceIn(0, 65535).toShort())
  return Base64.encodeToString(bytes.array(), Base64.NO_WRAP)
}
