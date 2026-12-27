package com.alaydriem.folium.sync

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent

// The notification of a repo that does not sync. Each repo has at most one.
object Notices {
  private const val CHANNEL = "sync"
  private const val ID = 1
  private const val REPO = "com.alaydriem.folium.sync.REPO"

  // Without the permission Android shows nothing, and says nothing.
  fun show(context: Context, repoId: String, text: String) {
    val manager = context.getSystemService(NotificationManager::class.java)
    manager.createNotificationChannel(
      NotificationChannel(CHANNEL, "Sync", NotificationManager.IMPORTANCE_DEFAULT),
    )
    val notice = Notification.Builder(context, CHANNEL)
      .setSmallIcon(R.drawable.folium_notice)
      .setContentText(text)
      .setStyle(Notification.BigTextStyle().bigText(text))
      .setContentIntent(tap(context, repoId))
      .setAutoCancel(true)
      .setOnlyAlertOnce(true)
      .build()
    manager.notify(repoId, ID, notice)
  }

  fun clear(context: Context, repoId: String) {
    context.getSystemService(NotificationManager::class.java).cancel(repoId, ID)
  }

  // The repo of the notice that opened Folium, one time for each tap.
  fun taken(intent: Intent): String? {
    val old = intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0
    val repoId = intent.getStringExtra(REPO)
    intent.removeExtra(REPO)
    return if (old) null else repoId
  }

  private fun tap(context: Context, repoId: String): PendingIntent {
    val open = Intent(Intent.ACTION_MAIN)
      .setClassName(context, "${context.packageName}.MainActivity")
      // Android compares this, and not the extras, to tell two of these apart.
      .setIdentifier(repoId)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      .putExtra(REPO, repoId)
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    return PendingIntent.getActivity(context, 0, open, flags)
  }
}
