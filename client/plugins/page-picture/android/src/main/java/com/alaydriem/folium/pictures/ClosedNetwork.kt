package com.alaydriem.folium.pictures

import android.os.Handler
import androidx.webkit.ProxyConfig
import androidx.webkit.ProxyController
import androidx.webkit.WebViewFeature

// Sends all that a webview of this process asks the network for to a proxy that is not there.
// A webview that blocks network loads still opens a connection for a `preconnect` link.
class ClosedNetwork(private val main: Handler) {
  private var closed = false
  private var next: (() -> Unit)? = null

  fun close() {
    if (!WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) {
      // The picture itself then fails, before the page is loaded.
      closed = true
      return
    }
    val nowhere = ProxyConfig.Builder()
      .addProxyRule(NOWHERE)
      // Without this the phone's own addresses go past the proxy.
      .removeImplicitRules()
      .build()
    ProxyController.getInstance().setProxyOverride(nowhere, { main.post(it) }) {
      closed = true
      next?.invoke()
      next = null
    }
  }

  // Runs `work` once the proxy is in place. Only the last work that waits is kept.
  fun whenClosed(work: () -> Unit) {
    if (closed) work() else next = work
  }

  private companion object {
    const val NOWHERE = "http://127.0.0.1:9"
  }
}
