package com.alaydriem.folium.pictures;

import com.alaydriem.folium.pictures.IPageFiles;
import com.alaydriem.folium.pictures.IPictureAnswer;

oneway interface IPictures {
    // `deadline` is the time, as `uptimeMillis` gives it, after which no one waits.
    void take(String url, String frameScript, long deadline, IPageFiles files, IPictureAnswer answer);
}
