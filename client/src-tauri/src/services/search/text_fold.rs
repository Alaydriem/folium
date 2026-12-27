use std::ops::Range;

use unicode_normalization::char::{decompose_canonical, is_combining_mark};

// A text without case and accents, so that `oceane` finds `Océane`.
pub struct TextFold {
    folded: String,
    // For each character of the text: where it starts in the folded text, and its bytes.
    characters: Vec<(usize, Range<usize>)>,
}

impl TextFold {
    pub fn fold(text: &str) -> String {
        let mut folded = String::with_capacity(text.len());
        for character in text.chars() {
            Self::push(&mut folded, character);
        }
        folded
    }

    // Folds and remembers where each character came from.
    pub fn new(text: &str) -> Self {
        let mut folded = String::with_capacity(text.len());
        let characters = text
            .char_indices()
            .map(|(at, character)| {
                let start = folded.len();
                Self::push(&mut folded, character);
                (start, at..at + character.len_utf8())
            })
            .collect();
        Self { folded, characters }
    }

    // The bytes of the text behind each match of a folded query.
    pub fn matches(&self, query: &str) -> Vec<Range<usize>> {
        self.folded
            .match_indices(query)
            .filter_map(|(at, _)| {
                let first = self.characters.partition_point(|(start, _)| *start <= at);
                // A mark that was dropped starts where the next letter does, so it stays inside.
                let after = self
                    .characters
                    .partition_point(|(start, _)| *start < at + query.len());
                let marks = self.characters[after..]
                    .iter()
                    .take_while(|(start, range)| {
                        *start == at + query.len() && self.is_dropped(range)
                    })
                    .count();
                let start = self.characters.get(first.checked_sub(1)?)?.1.start;
                let end = self.characters.get((after + marks).checked_sub(1)?)?.1.end;
                Some(start..end)
            })
            .collect()
    }

    fn is_dropped(&self, range: &Range<usize>) -> bool {
        let next = self
            .characters
            .partition_point(|(_, other)| other.start <= range.start);
        let start = self.characters[next - 1].0;
        let end = self
            .characters
            .get(next)
            .map_or(self.folded.len(), |(start, _)| *start);
        start == end
    }

    fn push(folded: &mut String, character: char) {
        if character.is_ascii() {
            folded.push(character.to_ascii_lowercase());
            return;
        }
        decompose_canonical(character, |part| {
            if !is_combining_mark(part) {
                folded.extend(part.to_lowercase());
            }
        });
    }
}
