package com.alaydriem.folium.pictures

import app.tauri.annotation.InvokeArg

@InvokeArg
class TakeArgs {
  lateinit var url: String
  lateinit var frameScript: String
}
