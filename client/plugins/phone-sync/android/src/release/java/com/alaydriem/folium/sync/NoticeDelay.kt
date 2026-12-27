package com.alaydriem.folium.sync

object NoticeDelay {
  fun until(atMs: Long): Long = maxOf(0, atMs - System.currentTimeMillis())
}
