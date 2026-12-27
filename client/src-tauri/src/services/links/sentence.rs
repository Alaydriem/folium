use std::ops::Range;

// The sentence of a line that holds a part of it.
pub struct Sentence;

impl Sentence {
    // The most bytes kept on each side when there is no sentence end.
    const REACH: usize = 150;

    // The sentence around `part`, which is a range of bytes of `text`. A sentence does not go past
    // its line, and a full stop inside `part` does not end it. Only the text near `part` is read,
    // so one long line with many links costs no more than many short ones.
    pub fn around(text: &str, part: Range<usize>) -> Range<usize> {
        let mut low = part.start.saturating_sub(Self::REACH);
        while !text.is_char_boundary(low) {
            low -= 1;
        }
        let mut high = (part.end + Self::REACH).min(text.len());
        while !text.is_char_boundary(high) {
            high += 1;
        }

        let line_start = text[low..part.start]
            .rfind('\n')
            .map_or(low, |at| low + at + 1);
        let line_end = text[part.end..high]
            .find('\n')
            .map_or(high, |at| part.end + at);

        let mut start = line_start;
        for (at, character) in text[line_start..part.start].char_indices() {
            let after = line_start + at + character.len_utf8();
            if Self::ends(character, &text[after..]) {
                start = after;
            }
        }
        let end = text[part.end..line_end]
            .char_indices()
            .map(|(at, character)| (part.end + at + character.len_utf8(), character))
            .find(|(after, character)| Self::ends(*character, &text[*after..]))
            .map_or(line_end, |(after, _)| after);

        let kept = &text[start..end];
        let start = start + (kept.len() - kept.trim_start().len());
        let end = start + text[start..end].trim_end().len();
        start.min(part.start)..end.max(part.end)
    }

    fn ends(character: char, rest: &str) -> bool {
        matches!(character, '.' | '!' | '?') && rest.chars().next().is_none_or(char::is_whitespace)
    }
}
