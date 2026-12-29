package com.alaydriem.folium.pictures

import android.os.ParcelFileDescriptor

// Gives the process of the pictures the files of a page. Rust has the protocol and all its
// rules; this only carries its answer.
class PageFiles : IPageFiles.Stub() {
  override fun file(method: String, url: String, head: MutableList<String>): ParcelFileDescriptor {
    // Binder carries less than 1 MB, so the body goes through a pipe.
    val (read, write) = ParcelFileDescriptor.createPipe()
    head.addAll(nativeServe(method, url, write.detachFd()))
    return read
  }

  // Rust takes the descriptor, writes the body into it and closes it.
  private external fun nativeServe(method: String, url: String, body: Int): Array<String>
}
