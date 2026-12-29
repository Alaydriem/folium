use common::structs::{TextChange, VersionPart};
use diffy::{DiffOptions, Line};

// The text of a note with the marks of what changed in it: first by lines, then by words inside
// a changed place.
#[derive(Default)]
pub struct VersionDiff {
    parts: Vec<VersionPart>,
    // The changed place that is open: all that was removed stands before all that was added.
    removed: String,
    added: String,
}

impl VersionDiff {
    // A place with more lines on one side is marked by whole lines.
    const LINES_FOR_WORDS: usize = 200;

    // The parts have LF line ends. Without the removed ones they are `after`.
    pub fn parts(before: &str, after: &str) -> Vec<VersionPart> {
        let before = before.replace("\r\n", "\n");
        let after = after.replace("\r\n", "\n");
        let mut diff = Self::default();
        if before == after {
            diff.push(TextChange::Same, &after);
            return diff.parts;
        }
        let (mut removed, mut added) = (Vec::new(), Vec::new());
        for (change, line) in Self::compare(&before, &after) {
            match change {
                TextChange::Same => {
                    diff.place(&removed, &added);
                    removed.clear();
                    added.clear();
                    diff.push(TextChange::Same, &line);
                }
                TextChange::Removed => removed.push(line),
                TextChange::Added => added.push(line),
            }
        }
        diff.place(&removed, &added);
        diff.parts
    }

    // Each line of both texts in order, with what happened to it. The texts differ.
    fn compare(before: &str, after: &str) -> Vec<(TextChange, String)> {
        let mut options = DiffOptions::new();
        // Enough context for one hunk that holds every line.
        options.set_context_len(before.lines().count() + after.lines().count() + 1);
        let patch = options.create_patch(before, after);
        patch
            .hunks()
            .iter()
            .flat_map(|hunk| hunk.lines())
            .map(|line| match line {
                Line::Context(text) => (TextChange::Same, text.to_string()),
                Line::Delete(text) => (TextChange::Removed, text.to_string()),
                Line::Insert(text) => (TextChange::Added, text.to_string()),
            })
            .collect()
    }

    // The lines of one changed place.
    fn place(&mut self, removed: &[String], added: &[String]) {
        let small = |lines: &[String]| (1..=Self::LINES_FOR_WORDS).contains(&lines.len());
        let by_words = small(removed) && small(added);
        let (removed, added) = (removed.concat(), added.concat());
        if by_words {
            self.words(&removed, &added);
        } else {
            self.push(TextChange::Removed, &removed);
            self.push(TextChange::Added, &added);
        }
    }

    fn words(&mut self, before: &str, after: &str) {
        let words = Self::compare(&Self::helper(before), &Self::helper(after));
        // A token that is a line end is its own line of the helper text.
        let words: Vec<(TextChange, &str)> = words
            .iter()
            .map(|(change, line)| match line.as_str() {
                "\n" => (*change, "\n"),
                line => (*change, line.strip_suffix('\n').unwrap_or(line)),
            })
            .collect();
        for (at, &(change, word)) in words.iter().enumerate() {
            match change {
                TextChange::Removed => self.removed.push_str(word),
                TextChange::Added => self.added.push_str(word),
                TextChange::Same if self.joins(word, &words[at + 1..]) => {
                    self.removed.push_str(word);
                    self.added.push_str(word);
                }
                TextChange::Same => self.push(TextChange::Same, word),
            }
        }
        self.close();
    }

    // One token on each line: a word, a run of spaces, a line end or any other sign.
    fn helper(text: &str) -> String {
        let kind = |c: char| match c {
            '\n' => None,
            c if c.is_alphanumeric() => Some(true),
            c if c.is_whitespace() => Some(false),
            _ => None,
        };
        let mut helper = String::new();
        let mut chars = text.chars().peekable();
        while let Some(first) = chars.next() {
            helper.push(first);
            if let Some(run) = kind(first) {
                while let Some(next) = chars.next_if(|&c| kind(c) == Some(run)) {
                    helper.push(next);
                }
            }
            if first != '\n' {
                helper.push('\n');
            }
        }
        helper
    }

    // Spaces that stand between two parts of one replacement belong to it, so that "all evening"
    // is one mark and not two.
    fn joins(&self, gap: &str, rest: &[(TextChange, &str)]) -> bool {
        let spaces = gap.chars().all(|c| c != '\n' && c.is_whitespace());
        let next = rest
            .iter()
            .take_while(|(change, _)| *change != TextChange::Same);
        let has = |wanted| next.clone().any(|(change, _)| *change == wanted);
        let open = !self.removed.is_empty() || !self.added.is_empty();
        spaces
            && open
            && next.clone().next().is_some()
            && (!self.removed.is_empty() || has(TextChange::Removed))
            && (!self.added.is_empty() || has(TextChange::Added))
    }

    fn close(&mut self) {
        let removed = std::mem::take(&mut self.removed);
        let added = std::mem::take(&mut self.added);
        self.push(TextChange::Removed, &removed);
        self.push(TextChange::Added, &added);
    }

    // Neighbours of one kind are one part.
    fn push(&mut self, change: TextChange, text: &str) {
        if text.is_empty() {
            return;
        }
        if change == TextChange::Same {
            self.close();
        }
        match self.parts.last_mut() {
            Some(last) if last.change == change => last.text.push_str(text),
            _ => self.parts.push(VersionPart {
                change,
                text: text.to_string(),
            }),
        }
    }
}
