package com.alaydriem.folium.sync

import android.content.Context
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

// Shows a planned notification. It needs no network and no Rust.
class NoticeWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
  override fun doWork(): Result {
    val repoId = inputData.getString(REPO)
    val text = inputData.getString(TEXT)
    if (repoId != null && text != null) Notices.show(applicationContext, repoId, text)
    return Result.success()
  }

  companion object {
    private const val REPO = "repo"
    private const val TEXT = "text"

    fun plan(context: Context, repoId: String, text: String, atMs: Long) {
      val request = OneTimeWorkRequestBuilder<NoticeWorker>()
        .setInitialDelay(NoticeDelay.until(atMs), TimeUnit.MILLISECONDS)
        .setInputData(Data.Builder().putString(REPO, repoId).putString(TEXT, text).build())
        .build()
      WorkManager.getInstance(context)
        .enqueueUniqueWork(name(repoId), ExistingWorkPolicy.REPLACE, request)
    }

    fun unplan(context: Context, repoId: String) {
      WorkManager.getInstance(context).cancelUniqueWork(name(repoId))
    }

    private fun name(repoId: String) = "folium-notice-$repoId"
  }
}
