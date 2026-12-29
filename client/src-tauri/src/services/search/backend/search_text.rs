use crate::services::index_store::NoteStamp;
use crate::services::search::TextFold;

// What a backend takes in for one file.
#[derive(Debug, Clone)]
pub struct SearchText {
    pub path: String,
    // What the file looked like when it was read.
    pub stamp: NoteStamp,
    // The text without case and accents. None for a file that is found by its name only.
    pub folded: Option<String>,
    // The readable text of an HTML artifact, for excerpts.
    pub page: Option<String>,
}

impl SearchText {
    // Takes in the text of the file as the words of a search are read.
    pub fn take(&mut self, text: &str) {
        self.folded = Some(TextFold::fold(text));
    }
}
