package com.alaydriem.folium.sync

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import java.io.File
import java.lang.ref.WeakReference
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

// The way between Android and the sync in Rust, with a window or with none.
object SyncBridge {
  private const val WORK = "folium-sync"

  private var ready = false
  private lateinit var app: Context
  // Only an open activity can ask the person something.
  private var activity = WeakReference<Activity>(null)

  // Must run before Tauri starts: Tauri sets the same Android context, and it stops the app when
  // one is there already. The main thread keeps that order.
  fun prepare(context: Context) {
    check(Looper.myLooper() == Looper.getMainLooper()) { "prepare runs on the main thread" }
    if (ready) return
    ready = true

    System.loadLibrary("folium_lib")
    app = context.applicationContext
    // The folders that Tauri gives to the app.
    val fault = nativePrepare(
      app,
      app.dataDir.absolutePath,
      app.cacheDir.absolutePath,
      File(app.dataDir, "logs").absolutePath,
    )
    // A run with no window has no other log yet.
    if (fault != null) Log.e("FoliumSync", "prepare: $fault")
  }

  // The same from any thread. Another thread waits until the main thread did it.
  fun prepareFromWorker(context: Context) {
    if (Looper.myLooper() == Looper.getMainLooper()) return prepare(context)
    val done = CountDownLatch(1)
    Handler(Looper.getMainLooper()).post {
      prepare(context)
      done.countDown()
    }
    done.await()
  }

  // Folium opened, or a tap on a notification came to it.
  fun opened(from: Activity, intent: Intent) {
    activity = WeakReference(from)
    Notices.taken(intent)?.let { nativeOpened(it) }
  }

  // Rust calls this. The system runs the sync when there is a network, also when Folium is gone.
  fun queue() {
    val request = OneTimeWorkRequestBuilder<SyncWorker>()
      .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
      .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
      .build()
    WorkManager.getInstance(app).enqueueUniqueWork(WORK, ExistingWorkPolicy.REPLACE, request)
  }

  // Rust calls these too.
  fun show(repoId: String, text: String) = Notices.show(app, repoId, text)

  fun clear(repoId: String) = Notices.clear(app, repoId)

  fun plan(repoId: String, text: String, atMs: Long) = NoticeWorker.plan(app, repoId, text, atMs)

  fun unplan(repoId: String) = NoticeWorker.unplan(app, repoId)

  // Before Android 13 a notification needs no permission.
  fun ask() {
    val open = activity.get() ?: return
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
    val wanted = Manifest.permission.POST_NOTIFICATIONS
    if (open.checkSelfPermission(wanted) == PackageManager.PERMISSION_GRANTED) return
    open.runOnUiThread { open.requestPermissions(arrayOf(wanted), 0) }
  }

  private external fun nativeOpened(repoId: String)

  // True when the system must try again.
  external fun nativeRun(id: String): Boolean

  external fun nativeStop(id: String)

  // What went wrong, or null.
  private external fun nativePrepare(
    context: Context,
    dataDir: String,
    cacheDir: String,
    logDir: String,
  ): String?
}
