package com.alaydriem.folium.pictures

import android.os.ParcelFileDescriptor
import android.os.RemoteException
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import java.io.ByteArrayInputStream

// Keeps the page at its own files. The app's process answers for those; all else is refused.
class PageClient(
  private val files: IPageFiles,
  private val loaded: () -> Unit,
  private val gone: (crashed: Boolean) -> Unit,
) : WebViewClient() {
  override fun shouldInterceptRequest(
    view: WebView,
    request: WebResourceRequest,
  ): WebResourceResponse {
    val url = request.url.toString()
    if (!url.startsWith(ORIGIN)) return refused()
    return try {
      val head = ArrayList<String>()
      answer(files.file(request.method, url, head), head)
    } catch (e: RemoteException) {
      refused()
    } catch (e: RuntimeException) {
      refused()
    }
  }

  // The main frame stays where it is.
  override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true

  override fun onPageFinished(view: WebView, url: String) = loaded()

  override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
    gone(detail.didCrash())
    return true
  }

  private fun answer(body: ParcelFileDescriptor, head: List<String>): WebResourceResponse {
    val stream = ParcelFileDescriptor.AutoCloseInputStream(body)
    val status = head[0].toInt()
    val headers = head.drop(1).chunked(2).associate { (name, value) -> name to value }
    val type = headers["content-type"] ?: "application/octet-stream"
    val mime = type.substringBefore(';').trim()
    val charset = type.substringAfter("charset=", "").trim().ifEmpty { null }
    val reason = if (status == 200) "OK" else "Refused"
    return WebResourceResponse(mime, charset, status, reason, headers, stream)
  }

  private fun refused(): WebResourceResponse {
    val nothing = ByteArrayInputStream(ByteArray(0))
    return WebResourceResponse("text/plain", null, 403, "Refused", emptyMap(), nothing)
  }

  private companion object {
    const val ORIGIN = "http://artifact.localhost/"
  }
}
