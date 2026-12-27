use crate::services::index_store::NoteStamp;

// Why a note is not in the index.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Unread {
    pub reason: String,
    // A file that another program holds can be read a moment later.
    pub may_pass: bool,
    // None when not even the size could be seen.
    pub stamp: Option<NoteStamp>,
}

impl Unread {
    pub fn new(reason: String, may_pass: bool, stamp: Option<NoteStamp>) -> Self {
        Self {
            reason,
            may_pass,
            stamp,
        }
    }

    pub fn held(reason: String) -> Self {
        Self::new(reason, true, None)
    }

    pub fn not_text(stamp: NoteStamp) -> Self {
        Self::new("the file is not UTF-8 text".to_string(), false, Some(stamp))
    }
}
