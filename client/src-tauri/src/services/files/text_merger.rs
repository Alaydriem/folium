use super::TextMerge;

pub struct TextMerger;

impl TextMerger {
    // A merge by line. A conflict gives no text, so no conflict marker can reach a file.
    pub fn merge(base: &str, mine: &str, other: &str) -> TextMerge {
        if mine == other || other == base {
            return TextMerge::Clean(mine.to_string());
        }
        if mine == base {
            return TextMerge::Clean(other.to_string());
        }
        match diffy::merge(base, mine, other) {
            Ok(text) => TextMerge::Clean(text),
            Err(_) => TextMerge::Conflict,
        }
    }
}
