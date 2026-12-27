use super::{NoteParser, StoredLink};
use crate::services::index_store::NoteStamp;

// What the index takes in of one note.
#[derive(Debug, Clone)]
pub struct IndexedNote {
    pub stamp: NoteStamp,
    pub links: Vec<StoredLink>,
}

impl IndexedNote {
    // `text` has LF line ends and no byte order mark.
    pub fn new(stamp: NoteStamp, text: &str) -> Self {
        Self {
            stamp,
            links: NoteParser::parse(text)
                .into_iter()
                .map(|link| StoredLink::new(text, link))
                .collect(),
        }
    }
}
