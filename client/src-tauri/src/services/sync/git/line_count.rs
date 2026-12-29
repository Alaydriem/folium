use diffy::Line;

use super::content_check::ContentCheck;

// How many lines two texts of a note differ in. A line of white space only is not counted.
pub(crate) struct LineCount;

impl LineCount {
    // For each changed place, the larger of the removed and the added lines. The line ends and
    // bytes that are not UTF-8 do not stop the count.
    pub fn between(old: &[u8], new: &[u8]) -> u32 {
        let (old, new) = (Self::text(old), Self::text(new));
        let patch = diffy::create_patch(&old, &new);
        let mut lines = 0;
        for hunk in patch.hunks() {
            let (mut removed, mut added) = (0u32, 0u32);
            for line in hunk.lines() {
                match line {
                    Line::Context(_) => {
                        lines += removed.max(added);
                        (removed, added) = (0, 0);
                    }
                    Line::Delete(line) => removed += Self::holds(line),
                    Line::Insert(line) => added += Self::holds(line),
                }
            }
            lines += removed.max(added);
        }
        lines
    }

    // One for a line that holds something.
    fn holds(line: &str) -> u32 {
        u32::from(!line.trim().is_empty())
    }

    // A last line with no line end would differ from the same line with one.
    fn text(bytes: &[u8]) -> String {
        let mut text = String::from_utf8_lossy(&ContentCheck::plain(bytes)).into_owned();
        if !text.is_empty() && !text.ends_with('\n') {
            text.push('\n');
        }
        text
    }
}
