use diffy::{DiffOptions, Line};

// Two versions of a text in one: shared lines once, and where they differ, the lines of both.
pub(crate) struct UnionText;

impl UnionText {
    pub fn join(mine: &str, other: &str) -> String {
        let mut options = DiffOptions::new();
        // Enough context for one hunk that holds every line.
        options.set_context_len(mine.lines().count() + other.lines().count() + 1);
        let patch = options.create_patch(mine, other);
        if patch.hunks().is_empty() {
            return mine.to_string();
        }
        let mut joined = String::new();
        for hunk in patch.hunks() {
            for line in hunk.lines() {
                let (Line::Context(text) | Line::Delete(text) | Line::Insert(text)) = line;
                if !joined.is_empty() && !joined.ends_with('\n') {
                    joined.push('\n');
                }
                joined.push_str(text);
            }
        }
        joined
    }
}
