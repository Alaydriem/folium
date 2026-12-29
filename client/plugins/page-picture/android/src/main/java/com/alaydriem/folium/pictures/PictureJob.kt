package com.alaydriem.folium.pictures

import android.os.SystemClock

// One picture that is wanted. `done` gets the JPEG, or why there is none and whether the
// process of the pictures was lost.
class PictureJob(
  val url: String,
  val frameScript: String,
  val done: (jpeg: ByteArray?, why: String?, lost: Boolean) -> Unit,
) {
  // Every job has its answer by this time, which is before Rust stops waiting.
  val deadline = SystemClock.uptimeMillis() + LIMIT_MS

  private companion object {
    const val LIMIT_MS = 28_000L
  }
}
