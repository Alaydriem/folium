package com.alaydriem.folium.sync

import android.content.Context
import androidx.work.Worker
import androidx.work.WorkerParameters

// One try of the system to send what waits.
class SyncWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
  // The id of the work stays the same when it is tried again.
  private val run = "$id-$runAttemptCount"

  override fun doWork(): Result {
    SyncBridge.prepareFromWorker(applicationContext)
    return if (SyncBridge.nativeRun(run)) Result.retry() else Result.success()
  }

  override fun onStopped() {
    // The stop can come before `doWork`, when the library is not loaded.
    SyncBridge.prepareFromWorker(applicationContext)
    SyncBridge.nativeStop(run)
  }
}
