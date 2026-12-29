package com.alaydriem.folium.pictures

import android.annotation.SuppressLint
import android.app.Presentation
import android.content.Context
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.os.Handler
import android.os.Looper
import android.os.RemoteException
import android.os.SystemClock
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebView
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature

// One picture of one page, in a window on a display that nothing shows. A display and not a
// plain view, so that WebGL is in the picture. It ends the renderer when it is done, and only
// then answers: no page can meet what another page left in a renderer.
class PageShot(
  private val context: Context,
  private val files: IPageFiles,
  private val answer: IPictureAnswer,
  private val deadline: Long,
  private val ended: () -> Unit,
) {
  private val main = Handler(Looper.getMainLooper())
  private val frames = PageFrames(WIDTH, HEIGHT, main)
  private var display: VirtualDisplay? = null
  private var window: Presentation? = null
  private var view: WebView? = null
  private var over = false
  private var closed = false
  private var settling = false
  // Sent when the renderer is gone.
  private var reply: (() -> Unit)? = null

  // The time that the page had. With too little of it, a page that did not finish is not at
  // fault: the process started late.
  private var given = 0L

  // True for the page of one picture, which is pictured only with its picture.
  private var whole = false

  // A page that never ends its load is pictured as it is by then. With too little time, that
  // picture would be kept as a good one, so it counts as lost.
  private val slow = Runnable {
    if (whole || given < FAIR_MS) fail(UNFINISHED, given < FAIR_MS) else settle()
  }

  private val stuck = Runnable { fail(UNFINISHED, given < FAIR_MS) }

  // For a renderer that does not say that it is gone.
  private val silent = Runnable { close() }

  @SuppressLint("SetJavaScriptEnabled")
  fun start(url: String, frameScript: String) {
    whole = url.endsWith(COPY_PAGE)
    try {
      check(
        WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT) &&
          WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE),
      ) {
        "the webview is too old"
      }
      val displays = context.getSystemService(DisplayManager::class.java)
      val made = displays.createVirtualDisplay(
        "folium-picture",
        WIDTH,
        HEIGHT,
        // One CSS pixel is one pixel of the display.
        DPI,
        frames.surface,
        DisplayManager.VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY,
      )
      display = made
      val shown = Presentation(context, made.display)
      window = shown
      val page = WebView(shown.context)
      view = page
      page.settings.apply {
        javaScriptEnabled = true
        blockNetworkLoads = true
        allowFileAccess = false
        allowContentAccess = false
        javaScriptCanOpenWindowsAutomatically = false
        // With one window only, a new window would take the place of the page.
        setSupportMultipleWindows(true)
      }
      CookieManager.getInstance().setAcceptCookie(false)
      // The page has an opaque origin, which no narrower rule names. The script looks itself at
      // where it runs.
      WebViewCompat.addDocumentStartJavaScript(page, frameScript, setOf("*"))
      page.webViewClient = PageClient(files, ::settle, ::gone)
      page.webChromeClient = PageChrome()
      shown.setContentView(
        page,
        ViewGroup.LayoutParams(
          ViewGroup.LayoutParams.MATCH_PARENT,
          ViewGroup.LayoutParams.MATCH_PARENT,
        ),
      )
      shown.show()
      val now = SystemClock.uptimeMillis()
      val last = deadline - ANSWER_MS
      given = last - now
      main.postAtTime(slow, minOf(now + LOAD_MS, last - GRAB_MS))
      main.postAtTime(stuck, last)
      page.loadUrl(url)
    } catch (e: RuntimeException) {
      fail(e.toString(), false)
    }
  }

  // Ends a picture that is no longer wanted.
  fun abandon() = fail("another picture was asked for", true)

  private fun finish(send: () -> Unit) {
    if (over) return
    over = true
    reply = send
    main.removeCallbacksAndMessages(null)
    if (view?.webViewRenderProcess?.terminate() == true) {
      main.postDelayed(silent, GONE_MS)
    } else {
      close()
    }
  }

  // Frees all of it, then answers.
  private fun close() {
    if (closed) return
    closed = true
    main.removeCallbacksAndMessages(null)
    window?.dismiss()
    (view?.parent as? ViewGroup)?.removeView(view)
    view?.destroy()
    display?.release()
    frames.close()
    window = null
    view = null
    display = null
    try {
      reply?.invoke()
    } catch (e: RemoteException) {
      // The app is gone, so no one waits.
    }
    ended()
  }

  // Waits until what the page drew is on the display.
  private fun settle() {
    if (settling || over) return
    settling = true
    main.removeCallbacks(slow)
    drawn {
      main.postDelayed({ drawn { main.postDelayed(::grab, FRAME_MS) } }, SETTLE_MS)
    }
  }

  private fun drawn(then: () -> Unit) {
    view?.postVisualStateCallback(
      0,
      object : WebView.VisualStateCallback() {
        override fun onComplete(requestId: Long) {
          if (!over) then()
        }
      },
    )
  }

  private fun grab() {
    val jpeg = try {
      frames.jpeg(PICTURE_WIDTH, PICTURE_HEIGHT, QUALITY)
    } catch (e: RuntimeException) {
      null
    }
    if (jpeg == null) fail("nothing was drawn", false) else finish { answer.picture(jpeg) }
  }

  // A renderer that the system ended is not the fault of the page. One that crashed is.
  private fun gone(crashed: Boolean) {
    // Else it is the end that this picture asked for.
    if (!over) {
      over = true
      reply = { answer.failed("the renderer ended", !crashed) }
    }
    close()
  }

  private fun fail(why: String, lost: Boolean) = finish { answer.failed(why, lost) }

  private companion object {
    const val UNFINISHED = "the page did not finish"
    const val COPY_PAGE = "/folium-copy.html"
    const val WIDTH = 1400
    const val HEIGHT = 900
    const val DPI = 160
    const val PICTURE_WIDTH = 560
    const val PICTURE_HEIGHT = 360
    const val QUALITY = 80
    const val LOAD_MS = 20_000L
    // What is kept of the deadline to end the renderer and to answer.
    const val ANSWER_MS = 2_000L
    // What a picture of a page that still loads needs before the last moment.
    const val GRAB_MS = 2_000L
    const val GONE_MS = 1_000L
    const val FAIR_MS = 15_000L
    const val SETTLE_MS = 800L
    const val FRAME_MS = 200L
  }
}
