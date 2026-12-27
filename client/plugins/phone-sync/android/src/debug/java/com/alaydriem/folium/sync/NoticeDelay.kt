package com.alaydriem.folium.sync

// A test cannot wait for a day: `adb shell setprop debug.folium.notice_ms 20000`.
object NoticeDelay {
  fun until(atMs: Long): Long {
    val process = ProcessBuilder("getprop", "debug.folium.notice_ms").start()
    val short = process.inputStream.bufferedReader().use { it.readText() }.trim().toLongOrNull()
    return short ?: maxOf(0, atMs - System.currentTimeMillis())
  }
}
