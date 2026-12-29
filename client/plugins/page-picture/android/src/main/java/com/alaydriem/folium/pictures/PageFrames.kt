package com.alaydriem.folium.pictures

import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.media.Image
import android.media.ImageReader
import android.os.Handler
import android.view.Surface
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer

// Takes what a display draws, and keeps the newest frame.
class PageFrames(private val width: Int, private val height: Int, handler: Handler) {
  private val reader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 3)
  private var newest: Image? = null

  val surface: Surface get() = reader.surface

  init {
    // A frame that stays in the reader would stop the drawing.
    reader.setOnImageAvailableListener({
      val next = it.acquireLatestImage()
      if (next != null) {
        newest?.close()
        newest = next
      }
    }, handler)
  }

  // The newest frame as a JPEG of this size, or null when nothing was drawn.
  fun jpeg(toWidth: Int, toHeight: Int, quality: Int): ByteArray? {
    val plane = newest?.planes?.get(0) ?: return null
    val stride = plane.rowStride / plane.pixelStride
    // The last row can be shorter than the others.
    val pixels = ByteBuffer.allocateDirect(plane.rowStride * height)
    pixels.put(plane.buffer.duplicate().apply { rewind() })
    pixels.rewind()
    val padded = Bitmap.createBitmap(stride, height, Bitmap.Config.ARGB_8888)
    padded.copyPixelsFromBuffer(pixels)
    val whole = Bitmap.createBitmap(padded, 0, 0, width, height)
    val small = Bitmap.createScaledBitmap(whole, toWidth, toHeight, true)
    val out = ByteArrayOutputStream()
    small.compress(Bitmap.CompressFormat.JPEG, quality, out)
    for (bitmap in listOf(small, whole, padded)) bitmap.recycle()
    return out.toByteArray()
  }

  fun close() {
    reader.setOnImageAvailableListener(null, null)
    newest?.close()
    newest = null
    reader.close()
  }
}
