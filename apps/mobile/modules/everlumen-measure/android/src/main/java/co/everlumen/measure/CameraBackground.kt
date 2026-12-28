package co.everlumen.measure

import android.opengl.GLES11Ext
import android.opengl.GLES20
import com.google.ar.core.Coordinates2d
import com.google.ar.core.Frame
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer

/** Draws the camera's picture across the view. Used on the GL thread only. */
internal class CameraBackground {
  val texture: Int
  private val program: Int
  private val position: Int
  private val coordinate: Int
  private val corners = floats(-1f, -1f, 1f, -1f, -1f, 1f, 1f, 1f)
  private val onTexture = floats(0f, 0f, 0f, 0f, 0f, 0f, 0f, 0f)
  private var placed = false

  init {
    val ids = IntArray(1)
    GLES20.glGenTextures(1, ids, 0)
    texture = ids[0]
    val target = GLES11Ext.GL_TEXTURE_EXTERNAL_OES
    GLES20.glBindTexture(target, texture)
    GLES20.glTexParameteri(target, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE)
    GLES20.glTexParameteri(target, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE)
    GLES20.glTexParameteri(target, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR)
    GLES20.glTexParameteri(target, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR)

    program = GLES20.glCreateProgram()
    GLES20.glAttachShader(program, shader(GLES20.GL_VERTEX_SHADER, VERTEX))
    GLES20.glAttachShader(program, shader(GLES20.GL_FRAGMENT_SHADER, FRAGMENT))
    GLES20.glLinkProgram(program)
    position = GLES20.glGetAttribLocation(program, "position")
    coordinate = GLES20.glGetAttribLocation(program, "coordinate")
  }

  fun draw(frame: Frame) {
    if (!placed || frame.hasDisplayGeometryChanged()) {
      corners.rewind()
      onTexture.rewind()
      frame.transformCoordinates2d(
        Coordinates2d.OPENGL_NORMALIZED_DEVICE_COORDINATES,
        corners,
        Coordinates2d.TEXTURE_NORMALIZED,
        onTexture,
      )
      placed = true
    }
    // Nothing from the camera yet: the texture is empty.
    if (frame.timestamp == 0L) return
    corners.rewind()
    onTexture.rewind()
    GLES20.glDisable(GLES20.GL_DEPTH_TEST)
    GLES20.glUseProgram(program)
    GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
    GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, texture)
    GLES20.glVertexAttribPointer(position, 2, GLES20.GL_FLOAT, false, 0, corners)
    GLES20.glVertexAttribPointer(coordinate, 2, GLES20.GL_FLOAT, false, 0, onTexture)
    GLES20.glEnableVertexAttribArray(position)
    GLES20.glEnableVertexAttribArray(coordinate)
    GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4)
    GLES20.glDisableVertexAttribArray(position)
    GLES20.glDisableVertexAttribArray(coordinate)
  }

  private fun shader(type: Int, source: String): Int {
    val id = GLES20.glCreateShader(type)
    GLES20.glShaderSource(id, source)
    GLES20.glCompileShader(id)
    return id
  }

  private companion object {
    fun floats(vararg values: Float): FloatBuffer =
      ByteBuffer.allocateDirect(values.size * 4).order(ByteOrder.nativeOrder()).asFloatBuffer()
        .apply {
          put(values)
          rewind()
        }

    const val VERTEX = """
      attribute vec4 position;
      attribute vec2 coordinate;
      varying vec2 at;
      void main() {
        gl_Position = position;
        at = coordinate;
      }
    """

    const val FRAGMENT = """
      #extension GL_OES_EGL_image_external : require
      precision mediump float;
      varying vec2 at;
      uniform samplerExternalOES picture;
      void main() {
        gl_FragColor = texture2D(picture, at);
      }
    """
  }
}
