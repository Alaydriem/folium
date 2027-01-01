// The kind of a picture, by its first bytes.
pub struct ImageType;

impl ImageType {
    // `header` is the content type that the server gave. None when it names no picture, or when
    // the bytes are not one that Folium shows. An SVG can hold script, so the page may put it only
    // in an `img`, which runs none and loads nothing.
    pub fn of(header: Option<&str>, bytes: &[u8]) -> Option<&'static str> {
        let named = header?.split(';').next()?.trim().to_ascii_lowercase();
        if named == "image/svg+xml" {
            return Self::is_svg(bytes).then_some("image/svg+xml");
        }
        if !named.starts_with("image/") {
            return None;
        }
        Self::sniffed(bytes)
    }

    // True when the first element is `svg`.
    fn is_svg(bytes: &[u8]) -> bool {
        let Ok(text) = std::str::from_utf8(bytes) else {
            return false;
        };
        let mut rest = text.trim_start_matches('\u{feff}').trim_start();
        loop {
            let end = if rest.starts_with("<!--") {
                "-->"
            } else if rest.starts_with("<?") {
                "?>"
            } else if rest.starts_with("<!") {
                ">"
            } else {
                break;
            };
            let Some((_, after)) = rest.split_once(end) else {
                return false;
            };
            rest = after.trim_start();
        }
        rest.strip_prefix("<svg")
            .is_some_and(|after| after.starts_with(|next: char| !next.is_alphanumeric()))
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
