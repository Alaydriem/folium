use folium_lib::services::remote_images::ImageType;

const PNG: &[u8] = b"\x89PNG\r\n\x1a\n rest";

#[test]
fn needs_the_header_and_the_bytes_to_name_a_picture() {
    assert_eq!(ImageType::of(Some("image/png"), PNG), Some("image/png"));
    assert_eq!(
        ImageType::of(Some("IMAGE/JPEG; q=1"), b"\xff\xd8\xff\xe0"),
        Some("image/jpeg")
    );
    // The bytes decide which picture it is.
    assert_eq!(ImageType::of(Some("image/jpeg"), PNG), Some("image/png"));
    assert_eq!(
        ImageType::of(Some("image/webp"), b"RIFF\0\0\0\0WEBPVP8 "),
        Some("image/webp")
    );
    assert_eq!(
        ImageType::of(Some("image/gif"), b"GIF89a"),
        Some("image/gif")
    );

    assert_eq!(ImageType::of(Some("text/html"), PNG), None);
    assert_eq!(ImageType::of(None, PNG), None);
    assert_eq!(ImageType::of(Some("image/png"), b"<html>"), None);
    assert_eq!(ImageType::of(Some("image/png"), b"<svg/>"), None);
}

#[test]
fn takes_an_svg_that_its_server_names_and_that_starts_as_one() {
    for text in [
        "<svg/>",
        "<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>",
        "\u{feff}  \n<svg>",
        "<?xml version=\"1.0\"?>\n<!-- a bed --><!DOCTYPE svg PUBLIC \"a\" \"b\">\n<svg>",
    ] {
        let found = ImageType::of(Some("image/svg+xml; charset=utf-8"), text.as_bytes());
        assert_eq!(found, Some("image/svg+xml"), "{text}");
    }
    for text in [
        "<html><svg/></html>",
        "<svgs>",
        "<!-- <svg> -->",
        "<!-- <svg>",
        "svg",
        "",
    ] {
        let found = ImageType::of(Some("image/svg+xml"), text.as_bytes());
        assert_eq!(found, None, "{text}");
    }
    assert_eq!(ImageType::of(Some("image/svg+xml"), b"<svg \xff>"), None);
    assert_eq!(ImageType::of(Some("text/html"), b"<svg/>"), None);
}
