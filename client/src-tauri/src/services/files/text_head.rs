use std::path::Path;

use super::TextFile;

// The first lines of a text file, for its card.
pub struct TextHead;

impl TextHead {
    const LINES: usize = 30;

    // None for a file that is not text.
    pub fn of(file: &Path) -> Option<String> {
        let start = TextFile::start(file)?;
        let lines: Vec<&str> = start
            .trim_start_matches('\u{feff}')
            .lines()
            .take(Self::LINES)
            .collect();
        Some(lines.join("\n"))
    }
}
