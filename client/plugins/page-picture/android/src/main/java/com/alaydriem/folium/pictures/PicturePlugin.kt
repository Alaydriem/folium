package com.alaydriem.folium.pictures

import android.app.Activity
import android.util.Base64
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

// What Rust calls. No page can: the app gives no permission for this command.
@TauriPlugin
class PicturePlugin(activity: Activity) : Plugin(activity) {
  private val link = PictureLink(activity.applicationContext)

  @Command
  fun take(invoke: Invoke) {
    val args = invoke.parseArgs(TakeArgs::class.java)
    link.take(PictureJob(args.url, args.frameScript) { jpeg, why, lost ->
      if (jpeg == null) {
        invoke.reject(why, if (lost) "lost" else "page")
      } else {
        val taken = JSObject()
        taken.put("picture", Base64.encodeToString(jpeg, Base64.NO_WRAP))
        invoke.resolve(taken)
      }
    })
  }
}
