package com.alaydriem.folium.sync

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log

// Says if this process can read a stored token, never the token.
class TokenCheckReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    SyncBridge.prepare(context)
    Log.i("FoliumSync", "token read: ${nativeTokenRead()}")
  }

  private external fun nativeTokenRead(): Boolean
}
