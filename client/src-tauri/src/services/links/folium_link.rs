use percent_encoding::percent_decode_str;

// A link from another app: `folium://notebook/<name>/f/<path>`, or `a` for an artifact. Both
// letters name a file in the same way. The path is not checked here.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FoliumLink {
    pub notebook: String,
    pub path: String,
}

impl FoliumLink {
    const SCHEME: &'static str = "folium://";

    pub fn parse(text: &str) -> Option<FoliumLink> {
        let scheme = text.get(..Self::SCHEME.len())?;
        if !scheme.eq_ignore_ascii_case(Self::SCHEME) {
            return None;
        }
        // A plain `?` or `#` starts what another app added. In a name they are coded.
        let address = text[Self::SCHEME.len()..].split(['?', '#']).next()?;
        // Split before decoding, so that a coded slash does not split the name of a notebook.
        let mut parts = address.split('/');
        if parts.next()? != "notebook" {
            return None;
        }
        let notebook = Self::decode(parts.next()?)?;
        if !matches!(parts.next()?, "a" | "f") {
            return None;
        }
        let path = parts
            .map(Self::decode)
            .collect::<Option<Vec<_>>>()?
            .join("/");
        (!notebook.is_empty() && !path.is_empty()).then_some(Self { notebook, path })
    }

    fn decode(part: &str) -> Option<String> {
        let decoded = percent_decode_str(part).decode_utf8().ok()?;
        Some(decoded.into_owned())
    }
}
