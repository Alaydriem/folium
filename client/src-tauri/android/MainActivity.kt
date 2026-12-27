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
    // Before Tauri starts, as in a process that began with no window.
    SyncBridge.prepare(this)
    super.onCreate(savedInstanceState)
    // An activity that Android made again has the old intent.
    SyncBridge.opened(this, if (savedInstanceState == null) intent else Intent())
    window.setBackgroundDrawable(ColorDrawable(VOID_BACKGROUND))
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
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
