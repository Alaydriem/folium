package com.alaydriem.folium.pictures

import android.app.ActivityManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Process
import android.os.RemoteException

// The main process's way to the process of the pictures. All of it runs on the main thread.
class PictureLink(private val app: Context) : ServiceConnection {
  private val main = Handler(Looper.getMainLooper())
  private val files = PageFiles()
  private var service: IPictures? = null
  private var bound = false
  private var job: PictureJob? = null
  private val release = Runnable { release() }

  // Nothing came back in time, so whatever is in that process is not used again.
  private val late = Runnable {
    release()
    endProcess()
    lost()
  }

  fun take(wanted: PictureJob) {
    main.post {
      job?.let { end(it, null, "another picture was asked for", true) }
      main.removeCallbacks(release)
      job = wanted
      main.postAtTime(late, wanted.deadline)
      val there = service
      if (there != null) {
        send(there, wanted)
      } else if (!bound) {
        bind()
      }
    }
  }

  override fun onServiceConnected(name: ComponentName, binder: IBinder) {
    if (!bound) return
    val there = IPictures.Stub.asInterface(binder)
    service = there
    job?.let { send(there, it) }
  }

  override fun onServiceDisconnected(name: ComponentName) = lost()

  override fun onBindingDied(name: ComponentName) = lost()

  override fun onNullBinding(name: ComponentName) = lost()

  private fun bind() {
    val intent = Intent(app, PictureService::class.java)
    val started = try {
      // A binding that failed must be released too.
      bound = true
      app.bindService(intent, this, Context.BIND_AUTO_CREATE)
    } catch (e: SecurityException) {
      false
    }
    if (!started) lost()
  }

  private fun send(there: IPictures, wanted: PictureJob) {
    val answer = object : IPictureAnswer.Stub() {
      override fun picture(jpeg: ByteArray) {
        main.post { end(wanted, jpeg, null, false) }
      }

      override fun failed(why: String, lost: Boolean) {
        main.post { end(wanted, null, why, lost) }
      }
    }
    try {
      there.take(wanted.url, wanted.frameScript, wanted.deadline, files, answer)
    } catch (e: RemoteException) {
      lost()
    }
  }

  private fun end(of: PictureJob, jpeg: ByteArray?, why: String?, lost: Boolean) {
    if (job !== of) return
    job = null
    main.removeCallbacks(late)
    of.done(jpeg, why, lost)
    // The process is free to go when no more pictures are wanted.
    main.postDelayed(release, IDLE_MS)
  }

  // The service is not bound again here, so that Android does not start it again by itself.
  private fun lost() {
    release()
    job?.let { end(it, null, "the process of the pictures ended", true) }
  }

  private fun release() {
    if (bound) {
      try {
        app.unbindService(this)
      } catch (e: IllegalArgumentException) {
        // The system had no such binding.
      }
    }
    bound = false
    service = null
  }

  private fun endProcess() {
    val name = "${app.packageName}:pictures"
    app.getSystemService(ActivityManager::class.java).runningAppProcesses
      ?.filter { it.processName == name }
      ?.forEach { Process.killProcess(it.pid) }
  }

  private companion object {
    const val IDLE_MS = 10_000L
  }
}
