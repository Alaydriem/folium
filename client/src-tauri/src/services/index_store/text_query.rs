// How a folded text is asked for in the search index, which knows only which groups of three
// letters a text has. The answer can hold too many files, never too few.
pub struct TextQuery {
    letters: Vec<char>,
}

impl TextQuery {
    const GROUP: usize = 3;
    // Groups after these make the question slower and leave out next to nothing more.
    const MOST_GROUPS: usize = 32;
    const FILLER: char = '\u{1}';

    pub fn new(query: &str) -> Self {
        Self {
            letters: query.chars().map(Self::plain).collect(),
        }
    }

    // The text as it goes into the index. The end is filled up, so that the last letters begin a
    // group too.
    pub fn stored(text: &str) -> String {
        let mut stored: String = text.chars().map(Self::plain).collect();
        stored.push(Self::FILLER);
        stored.push(Self::FILLER);
        stored
    }

    // Too short to be a group: only the start of one.
    pub fn is_short(&self) -> bool {
        self.letters.len() < Self::GROUP
    }

    // The first and the first not any more of the groups that start with a short query.
    pub fn range(&self) -> (String, String) {
        let start: String = self.letters.iter().collect();
        let end = format!("{start}{}", char::MAX);
        (start, end)
    }

    pub fn every_group(&self) -> String {
        let groups: Vec<String> = self
            .letters
            .windows(Self::GROUP)
            .take(Self::MOST_GROUPS)
            .map(|group| group.iter().collect())
            .collect();
        Self::joined(&groups, " AND ")
    }

    pub fn any_group(groups: &[String]) -> String {
        Self::joined(groups, " OR ")
    }

    fn joined(groups: &[String], word: &str) -> String {
        groups
            .iter()
            .map(|group| format!("\"{}\"", group.replace('"', "\"\"")))
            .collect::<Vec<_>>()
            .join(word)
    }

    // The search index ends a text at a zero, and reads the other two as another letter.
    fn plain(letter: char) -> char {
        match letter {
            '\0' | '\u{fffe}' | '\u{ffff}' => Self::FILLER,
            letter => letter,
        }
    }
}
