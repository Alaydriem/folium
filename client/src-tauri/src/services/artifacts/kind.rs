// The files that an artifact can be made of. Every other file is never served: notes and data
// files are not in this list.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ArtifactKind {
    Page,
    Style,
    Script,
    Image,
    Font,
    Media,
    Wasm,
}

impl ArtifactKind {
    pub fn of(name: &str) -> Option<(Self, &'static str)> {
        let (_, extension) = name.rsplit_once('.')?;
        Some(match extension.to_ascii_lowercase().as_str() {
            "html" | "htm" => (Self::Page, "text/html; charset=utf-8"),
            "css" => (Self::Style, "text/css; charset=utf-8"),
            "js" | "mjs" => (Self::Script, "text/javascript; charset=utf-8"),
            "png" => (Self::Image, "image/png"),
            "jpg" | "jpeg" => (Self::Image, "image/jpeg"),
            "gif" => (Self::Image, "image/gif"),
            "webp" => (Self::Image, "image/webp"),
            "svg" => (Self::Image, "image/svg+xml"),
            "avif" => (Self::Image, "image/avif"),
            "bmp" => (Self::Image, "image/bmp"),
            "ico" => (Self::Image, "image/x-icon"),
            "woff" => (Self::Font, "font/woff"),
            "woff2" => (Self::Font, "font/woff2"),
            "ttf" => (Self::Font, "font/ttf"),
            "otf" => (Self::Font, "font/otf"),
            "mp3" => (Self::Media, "audio/mpeg"),
            "ogg" => (Self::Media, "audio/ogg"),
            "wav" => (Self::Media, "audio/wav"),
            "m4a" => (Self::Media, "audio/mp4"),
            "flac" => (Self::Media, "audio/flac"),
            "mp4" => (Self::Media, "video/mp4"),
            "webm" => (Self::Media, "video/webm"),
            "wasm" => (Self::Wasm, "application/wasm"),
            _ => return None,
        })
    }
}
