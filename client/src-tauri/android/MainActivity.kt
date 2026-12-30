package com.alaydriem.folium

import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.os.Bundle
import android.util.Log
import android.view.ViewGroup
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.alaydriem.folium.sync.SyncBridge

class MainActivity : TauriActivity() {
  companion object {
    private const val VOID_BACKGROUND = 0xFF1F2322.toInt()

    private const val INSET_FRACTION = 0.65f

    // Whether this process has had an activity before.
    private var activityMade = false
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    // The page is dark in both system themes, so the icons over it are always light.
    val bars = SystemBarStyle.dark(Color.TRANSPARENT)
    enableEdgeToEdge(statusBarStyle = bars, navigationBarStyle = bars)
    // The last answer to Back, after the page and Tauri. A closed activity would end the process,
    // and with it a sync that still runs.
    onBackPressedDispatcher.addCallback(
      object : OnBackPressedCallback(true) {
        override fun handleOnBackPressed() {
          moveTaskToBack(true)
        }
      },
    )
    // The link package reads the intent of each new activity. After a start from the recent apps,
    // and in an activity that Android made again, the link there was opened already.
    val history = intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0
    if (history || savedInstanceState != null) intent.data = null
    // Before Tauri starts, as in a process that began with no window.
    SyncBridge.prepare(this)
    super.onCreate(savedInstanceState)
    // The link package reads the intent only as it loads, one time in a process. A later activity
    // must hand its link over. An old link is gone from the intent by now.
    if (activityMade && intent.data != null) getPluginManager().onNewIntent(intent)
    activityMade = true
    // An activity that Android made again has the old intent.
    SyncBridge.opened(this, if (savedInstanceState == null) intent else Intent())
    window.setBackgroundDrawable(ColorDrawable(VOID_BACKGROUND))
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    // In an activity that Android made again, a new link can come before the link package is
    // there. The package then reads it from here.
    if (intent.data != null) setIntent(intent)
    SyncBridge.opened(this, intent)
  }

  override fun onWebViewCreate(webView: WebView) {
    webView.setBackgroundColor(VOID_BACKGROUND)

    ViewCompat.setOnApplyWindowInsetsListener(webView) { view, windowInsets ->
      val types =
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
      // Both types, so each edge takes whichever is deeper.
      val insets = windowInsets.getInsets(types)

      // A margin, not padding. Padding is inside the view's own bounds, so Chromium still lays
      // the page out against the full window. A margin makes the view itself smaller.
      val left = (insets.left * INSET_FRACTION).toInt()
      val top = (insets.top * INSET_FRACTION).toInt()
      val right = (insets.right * INSET_FRACTION).toInt()
      // The keyboard covers its whole height, so no fraction applies to it. A WebView does not
      // make its page smaller for the keyboard in a window that goes from edge to edge.
      val keyboard = windowInsets.getInsets(WindowInsetsCompat.Type.ime()).bottom
      val bottom = maxOf((insets.bottom * INSET_FRACTION).toInt(), keyboard)

      val params = view.layoutParams as? ViewGroup.MarginLayoutParams
      if (
        params != null &&
        (
          params.topMargin != top ||
          params.bottomMargin != bottom ||
          params.leftMargin != left ||
          params.rightMargin != right
        )
      ) {
        params.setMargins(left, top, right, bottom)
        view.layoutParams = params
      }

      val density = view.resources.displayMetrics.density

      // Installing a listener replaces the view's own onApplyWindowInsets, so the result
      // still has to be handed to it or Chromium is cut out of inset handling entirely. The
      // margin already holds these insets, so a newer WebView must not count them again.
      val rest = WindowInsetsCompat.Builder(windowInsets)
        .setInsets(types, Insets.NONE)
        .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
        .build()

      ViewCompat.onApplyWindowInsets(view, rest)
    }
  }
}
