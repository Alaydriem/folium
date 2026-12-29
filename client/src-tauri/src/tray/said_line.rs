use super::StuckLine;
use crate::services::sync::StuckRepo;

// The words that the icon by the clock says of the repos that stand still.
#[derive(Debug, Default)]
pub struct SaidLine {
    text: Option<String>,
}

impl SaidLine {
    pub fn new() -> Self {
        Self::default()
    }

    // The line to say from now on, or None while the words stay the same. With no line, the icon
    // says nothing of any repo, as when it is made.
    pub fn change(&mut self, stuck: &[StuckRepo]) -> Option<Option<StuckLine>> {
        let line = StuckLine::of(stuck);
        let text = line.as_ref().map(|line| line.text.clone());
        if text == self.text {
            return None;
        }
        self.text = text;
        Some(line)
    }
}
