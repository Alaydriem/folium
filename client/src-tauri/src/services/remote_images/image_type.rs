// The kind of a picture, by its first bytes.
pub struct ImageType;

impl ImageType {
    // `header` is the content type that the server gave. None when it names no picture, or when
    // the bytes are not one that Folium shows. SVG is not shown: it can hold script.
    pub fn of(header: Option<&str>, bytes: &[u8]) -> Option<&'static str> {
        let named = header?.split(';').next()?.trim().to_ascii_lowercase();
        if !named.starts_with("image/") || named.starts_with("image/svg") {
            return None;
        }
        Self::sniffed(bytes)
    }

    fn sniffed(bytes: &[u8]) -> Option<&'static str> {
        Some(match bytes {
            [0x89, b'P', b'N', b'G', b'\r', b'\n', 0x1a, b'\n', ..] => "image/png",
            [0xff, 0xd8, 0xff, ..] => "image/jpeg",
            [b'G', b'I', b'F', b'8', b'7' | b'9', b'a', ..] => "image/gif",
            [
                b'R',
                b'I',
                b'F',
                b'F',
                _,
                _,
                _,
                _,
                b'W',
                b'E',
                b'B',
                b'P',
                ..,
            ] => "image/webp",
            [
                _,
                _,
                _,
                _,
                b'f',
                b't',
                b'y',
                b'p',
                b'a',
                b'v',
                b'i',
                b'f' | b's',
                ..,
            ] => "image/avif",
            [b'B', b'M', ..] => "image/bmp",
            [0, 0, 1, 0, ..] => "image/x-icon",
            _ => return None,
        })
    }
}
