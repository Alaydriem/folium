use std::ops::Range;

use super::TextFold;
use crate::services::links::Sentence;

// The part of a text that a hit shows: the sentence of the first word that is found, with every
// word that stands in it.
pub struct SearchExcerpt {
    // Where the first match is, in UTF-16 units of the whole text.
    pub at: u32,
    pub text: String,
    // UTF-16 offsets in `text`, in order and apart from each other.
    pub ranges: Vec<(u32, u32)>,
}

impl SearchExcerpt {
    // `folded` is `text` folded, and so are the words. None when no word is on one line.
    pub fn of(text: &str, folded: &str, words: &[String]) -> Option<Self> {
        let found = words.iter().filter_map(|word| folded.find(word)).min()?;
        // Folding keeps every line end, so the line has the same number in both texts.
        let number = folded[..found].matches('\n').count();
        let mut offset = 0;
        for (index, line) in text.split('\n').enumerate() {
            if index < number {
                offset += line.len() + 1;
                continue;
            }
            return Self::in_line(&text[..offset], line, words);
        }
        None
    }

    fn in_line(before: &str, line: &str, words: &[String]) -> Option<Self> {
        let line_fold = TextFold::new(line);
        let mut matches: Vec<Range<usize>> = words
            .iter()
            .flat_map(|word| line_fold.matches(word))
            .collect();
        matches.sort_by_key(|range| (range.start, range.end));
        let first = matches.first()?.clone();
        let sentence = Sentence::around(line, first.clone());
        let units = |text: &str| text.encode_utf16().count() as u32;
        let mut ranges: Vec<(u32, u32)> = Vec::new();
        for range in matches
            .iter()
            .filter(|range| range.start >= sentence.start && range.end <= sentence.end)
        {
            let start = units(&line[sentence.start..range.start]);
            let end = units(&line[sentence.start..range.end]);
            // One word can be a part of another, and two marks must not cross.
            match ranges.last_mut() {
                Some(last) if start < last.1 => last.1 = last.1.max(end),
                _ => ranges.push((start, end)),
            }
        }
        Some(Self {
            at: units(before) + units(&line[..first.start]),
            text: line[sentence].to_string(),
            ranges,
        })
    }
}
