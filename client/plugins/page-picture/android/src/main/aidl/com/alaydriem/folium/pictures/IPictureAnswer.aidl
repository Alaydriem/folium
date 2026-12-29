package com.alaydriem.folium.pictures;

oneway interface IPictureAnswer {
    void picture(in byte[] jpeg);

    void failed(String why, boolean lost);
}
