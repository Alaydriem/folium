package com.alaydriem.folium.pictures

import android.net.Uri
import android.os.Message
import android.webkit.GeolocationPermissions
import android.webkit.JsPromptResult
import android.webkit.JsResult
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView

// Says no to all that a page can ask for. A question that waited for a person would hold the
// page for ever.
class PageChrome : WebChromeClient() {
  override fun onCreateWindow(view: WebView, dialog: Boolean, gesture: Boolean, result: Message) =
    false

  override fun onPermissionRequest(request: PermissionRequest) = request.deny()

  override fun onGeolocationPermissionsShowPrompt(
    origin: String,
    callback: GeolocationPermissions.Callback,
  ) = callback.invoke(origin, false, false)

  override fun onJsAlert(view: WebView, url: String, message: String, result: JsResult) =
    cancel(result)

  override fun onJsConfirm(view: WebView, url: String, message: String, result: JsResult) =
    cancel(result)

  override fun onJsPrompt(
    view: WebView,
    url: String,
    message: String,
    value: String?,
    result: JsPromptResult,
  ) = cancel(result)

  override fun onJsBeforeUnload(view: WebView, url: String, message: String, result: JsResult) =
    cancel(result)

  override fun onShowFileChooser(
    view: WebView,
    files: ValueCallback<Array<Uri>>,
    params: FileChooserParams,
  ): Boolean {
    files.onReceiveValue(null)
    return true
  }

  private fun cancel(result: JsResult): Boolean {
    result.cancel()
    return true
  }
}
