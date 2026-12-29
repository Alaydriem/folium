package com.alaydriem.folium.pictures;

interface IPageFiles {
    // The body of the answer. `head` gets the status, then each header name and its value.
    ParcelFileDescriptor file(String method, String url, out List<String> head);
}
