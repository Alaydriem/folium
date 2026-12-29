package com.alaydriem.folium.pictures

import android.app.Service
import android.content.Intent
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.webkit.WebView

// Draws pages in the process `:pictures`. Rust is not loaded here.
class PictureService : Service() {
  private val main = Handler(Looper.getMainLooper())
  // The picture that is taken, until its renderer is gone.
  private var shot: PageShot? = null
  private var waiting: (() -> Unit)? = null
  private val network = ClosedNetwork(main)

  private val pictures = object : IPictures.Stub() {
    override fun take(
      url: String,
      frameScript: String,
      deadline: Long,
      files: IPageFiles,
      answer: IPictureAnswer,
    ) {
      main.post {
        network.whenClosed {
          waiting = {
            val made = PageShot(this@PictureService, files, answer, deadline, ::ended)
            shot = made
            made.start(url, frameScript)
          }
          shot?.abandon()
          next()
        }
      }
    }
  }

  override fun onCreate() {
    super.onCreate()
    // Two processes cannot share the data of a webview. It can be set only once, before the
    // first webview.
    if (!named) {
      WebView.setDataDirectorySuffix("pictures")
      named = true
    }
    network.close()
  }

  override fun onBind(intent: Intent): IBinder = pictures

  override fun onDestroy() {
    waiting = null
    shot?.abandon()
    super.onDestroy()
  }

  private fun ended() {
    shot = null
    next()
  }

  // A renderer is shared, so a picture starts only when the one before it is all gone.
  private fun next() {
    if (shot != null) return
    val start = waiting ?: return
    waiting = null
    start()
  }

  private companion object {
    var named = false
  }
}
